import crypto from 'node:crypto';
import { pool } from '../db.js';
import { HttpError } from '../lib/errors.js';
import { distanceKm, etaMinutes } from '../lib/eta.js';
import { dishProblems } from '../lib/safety.js';
import { getProfile } from './users.js';

export const LARGE_ORDER_LIMIT = 2000;
export const MAX_QTY_PER_DISH = 20;
export const money = (n) => Math.round(n * 100) / 100;

async function loadDish(db, dishId) {
  const [rows] = await db.query(
    `SELECT d.id, d.restaurant_id, d.name, d.veg_type, d.jain_friendly, d.spice_level, d.price,
            d.prep_minutes, r.name AS restaurant_name, r.is_open
       FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE d.id = ?`,
    [dishId],
  );
  if (!rows.length) throw new HttpError(404, 'dish_not_found', 'No such dish');
  const d = rows[0];
  const [al] = await db.query('SELECT allergen FROM dish_allergens WHERE dish_id = ?', [dishId]);
  return { ...d, jain_friendly: Boolean(d.jain_friendly), is_open: Boolean(d.is_open), allergens: al.map((a) => a.allergen) };
}

// GUARDRAILS 1, 2, 5: closed restaurant, diet, allergens
function assertOrderable(profile, dish) {
  if (!dish.is_open) {
    throw new HttpError(409, 'restaurant_closed', `${dish.restaurant_name} is closed and cannot take orders right now`);
  }
  const problems = dishProblems(profile, dish);
  if (problems.length) {
    throw new HttpError(422, 'unsafe_dish', `${dish.name} ${problems.join(' and ')}. It was not added.`);
  }
}

export async function viewCart(userId, db = pool) {
  await db.query('INSERT IGNORE INTO carts (user_id) VALUES (?)', [userId]);
  const profile = await getProfile(userId);
  const [cartRows] = await db.query(
    `SELECT c.restaurant_id, r.name, r.is_open, r.lat, r.lng
       FROM carts c LEFT JOIN restaurants r ON r.id = c.restaurant_id WHERE c.user_id = ?`,
    [userId],
  );
  const cart = cartRows[0];
  const [items] = await db.query(
    `SELECT ci.dish_id, ci.quantity, d.name, d.price, d.prep_minutes, d.veg_type, d.jain_friendly, d.spice_level
       FROM cart_items ci JOIN dishes d ON d.id = ci.dish_id
      WHERE ci.user_id = ? ORDER BY d.name`,
    [userId],
  );

  const amap = new Map();
  if (items.length) {
    const [al] = await db.query('SELECT dish_id, allergen FROM dish_allergens WHERE dish_id IN (?)', [items.map((i) => i.dish_id)]);
    for (const a of al) {
      if (!amap.has(a.dish_id)) amap.set(a.dish_id, []);
      amap.get(a.dish_id).push(a.allergen);
    }
  }

  const blocking = []; // problems that stop the order
  const warnings = []; // problems we only tell the user about
  if (items.length && cart.restaurant_id && !cart.is_open) blocking.push(`${cart.name} is closed`);
  for (const i of items) {
    const problems = dishProblems(profile, {
      veg_type: i.veg_type, jain_friendly: Boolean(i.jain_friendly), allergens: amap.get(i.dish_id) ?? [],
    });
    if (problems.length) blocking.push(`${i.name} ${problems.join(' and ')}`);
  }

  const total = money(items.reduce((sum, i) => sum + i.price * i.quantity, 0));
  const budget = profile.default_budget ? { limit: profile.default_budget, exceeded: total > profile.default_budget } : null;
  if (budget?.exceeded) warnings.push(`Total Rs ${total} is above your budget of Rs ${budget.limit}`);
  if (total > LARGE_ORDER_LIMIT) warnings.push(`Large order: total is above Rs ${LARGE_ORDER_LIMIT}, extra confirmation is needed`);

  const eta = items.length
    ? etaMinutes(
        Math.max(...items.map((i) => i.prep_minutes)),
        distanceKm(profile.lat, profile.lng, cart.lat, cart.lng),
      )
    : null;

  return {
    restaurant: items.length ? { id: cart.restaurant_id, name: cart.name, is_open: Boolean(cart.is_open) } : null,
    items: items.map((i) => ({
      dish_id: i.dish_id, name: i.name, quantity: i.quantity, unit_price: i.price,
      line_total: money(i.price * i.quantity), spice_level: i.spice_level, veg_type: i.veg_type,
    })),
    item_count: items.reduce((n, i) => n + i.quantity, 0),
    total,
    currency: 'INR',
    delivery_address: profile.address_line,
    eta_minutes: eta,
    budget,
    large_order: total > LARGE_ORDER_LIMIT,
    blocking_issues: blocking,
    warnings,
    can_order: items.length > 0 && blocking.length === 0,
  };
}

// A fingerprint of the cart. If anything changes after preview, the fingerprint changes.
export function cartHash(userId, view) {
  const payload = JSON.stringify({
    u: userId,
    r: view.restaurant?.id ?? null,
    a: view.delivery_address,
    i: view.items.map((i) => [i.dish_id, i.quantity, i.unit_price]).sort((a, b) => a[0].localeCompare(b[0])),
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

// mode "add": quantity is added. mode "set": quantity becomes exactly this (0 removes the dish).
export async function addToCart(userId, { dish_id, quantity = 1, mode = 'add', max_total }) {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_QTY_PER_DISH) {
    throw new HttpError(400, 'invalid_quantity', `quantity must be between 0 and ${MAX_QTY_PER_DISH}`);
  }
  if (mode === 'add' && quantity < 1) throw new HttpError(400, 'invalid_quantity', 'quantity must be at least 1');

  const profile = await getProfile(userId);
  const dish = await loadDish(pool, dish_id);
  const removing = mode === 'set' && quantity === 0;
  if (!removing) assertOrderable(profile, dish);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('INSERT IGNORE INTO carts (user_id) VALUES (?)', [userId]);
    const [cartRows] = await conn.query('SELECT restaurant_id FROM carts WHERE user_id = ? FOR UPDATE', [userId]);
    const cartRestaurant = cartRows[0].restaurant_id;
    const [[{ n }]] = await conn.query('SELECT COUNT(*) AS n FROM cart_items WHERE user_id = ?', [userId]);

    if (!removing && n > 0 && cartRestaurant && cartRestaurant !== dish.restaurant_id) {
      throw new HttpError(409, 'different_restaurant',
        'Your cart already has dishes from another restaurant. Clear the cart first (one restaurant per order).');
    }

    const [cur] = await conn.query('SELECT quantity FROM cart_items WHERE user_id = ? AND dish_id = ?', [userId, dish.id]);
    const current = cur.length ? cur[0].quantity : 0;
    const newQty = mode === 'add' ? current + quantity : quantity;
    if (newQty > MAX_QTY_PER_DISH) {
      throw new HttpError(400, 'quantity_too_high', `Maximum ${MAX_QTY_PER_DISH} per dish`);
    }

    if (newQty <= 0) {
      await conn.query('DELETE FROM cart_items WHERE user_id = ? AND dish_id = ?', [userId, dish.id]);
    } else {
      await conn.query(
        'INSERT INTO cart_items (user_id, dish_id, quantity) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE quantity = VALUES(quantity)',
        [userId, dish.id, newQty],
      );
    }

    const [[{ left }]] = await conn.query('SELECT COUNT(*) AS `left` FROM cart_items WHERE user_id = ?', [userId]);
    const restaurantId = left === 0 ? null : removing ? cartRestaurant : dish.restaurant_id;
    await conn.query('UPDATE carts SET restaurant_id = ? WHERE user_id = ?', [restaurantId, userId]);

    const view = await viewCart(userId, conn);
    if (max_total !== undefined && view.total > max_total) {
      throw new HttpError(422, 'budget_exceeded', `This would make the total Rs ${view.total}, above the limit of Rs ${max_total}`);
    }
    await conn.commit();
    return view;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

export async function clearCart(userId) {
  await pool.query('DELETE FROM cart_items WHERE user_id = ?', [userId]);
  await pool.query('UPDATE carts SET restaurant_id = NULL WHERE user_id = ?', [userId]);
  return viewCart(userId);
}

// Step 1 of ordering: check everything and create a confirmation ID
export async function previewOrder(userId) {
  const view = await viewCart(userId);
  if (!view.items.length) throw new HttpError(400, 'cart_empty', 'Your cart is empty');
  if (view.blocking_issues.length) {
    throw new HttpError(409, 'cart_not_orderable', view.blocking_issues.join('; '));
  }
  const ttl = Number(process.env.CONFIRMATION_TTL_SECONDS || 300);

  // Only the newest preview stays valid
  await pool.query(
    'UPDATE confirmations SET expires_at = NOW() WHERE user_id = ? AND used_at IS NULL AND expires_at > NOW()',
    [userId],
  );
  const id = 'cnf_' + crypto.randomBytes(16).toString('hex');
  await pool.query(
    'INSERT INTO confirmations (id, user_id, cart_hash, total, expires_at) VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? SECOND))',
    [id, userId, cartHash(userId, view), view.total, ttl],
  );
  return {
    confirmation_id: id,
    expires_in_seconds: ttl,
    requires_extra_confirmation: view.total > LARGE_ORDER_LIMIT,
    cart: view,
    message: view.total > LARGE_ORDER_LIMIT
      ? `Total is Rs ${view.total}, above Rs ${LARGE_ORDER_LIMIT}. Ask the user to confirm twice, then call place_order with confirm_large_order=true.`
      : 'Show this cart to the user and wait for an explicit yes before calling place_order.',
  };
}