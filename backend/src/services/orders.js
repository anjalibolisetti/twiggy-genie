import { pool } from '../db.js';
import { HttpError } from '../lib/errors.js';
import { LARGE_ORDER_LIMIT, viewCart, cartHash } from './cart.js';

const FLOW = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
// At what fraction of the delivery time each stage starts
const STAGE_START = [0, 0.05, 0.15, 0.55, 1.0];
// Demo speed: 10 means a 30 minute delivery takes about 3 real minutes
const SPEEDUP = Number(process.env.ORDER_SIM_SPEEDUP || 10);

function timeBasedIndex(elapsedSeconds, etaMin) {
  const fraction = ((elapsedSeconds * SPEEDUP) / 60) / etaMin;
  let idx = 0;
  STAGE_START.forEach((start, i) => { if (fraction >= start) idx = i; });
  return idx;
}

async function present(db, o) {
  let status = o.status;
  if (status !== 'CANCELLED') {
    const idx = Math.max(FLOW.indexOf(status), timeBasedIndex(o.elapsed, o.eta_minutes));
    if (FLOW[idx] !== status) {
      status = FLOW[idx];
      await db.query('UPDATE orders SET status = ? WHERE id = ?', [status, o.id]);
    }
  }
  const [items] = await db.query(
    'SELECT dish_id, name, unit_price, quantity FROM order_items WHERE order_id = ? ORDER BY id',
    [o.id],
  );
  const idx = FLOW.indexOf(status);
  const remaining = status === 'CANCELLED' || status === 'DELIVERED'
    ? 0
    : Math.max(0, Math.ceil(o.eta_minutes - (o.elapsed * SPEEDUP) / 60));
  return {
    order_id: o.id,
    status,
    restaurant: { id: o.restaurant_id, name: o.restaurant_name },
    items: items.map((i) => ({ ...i, line_total: Math.round(i.unit_price * i.quantity * 100) / 100 })),
    total: o.total,
    currency: 'INR',
    delivery_address: o.delivery_address,
    eta_minutes: o.eta_minutes,
    eta_minutes_remaining: remaining,
    placed_at: o.placed_at,
    can_cancel: status === 'PLACED' || status === 'ACCEPTED',
    timeline: status === 'CANCELLED' ? [] : FLOW.map((s, i) => ({ status: s, reached: i <= idx })),
  };
}

// GUARDRAIL 6: every query has "AND user_id = ?". Someone else's order looks like "not found".
async function loadOrder(userId, orderId, db = pool) {
  const [rows] = await db.query(
    `SELECT o.*, TIMESTAMPDIFF(SECOND, o.placed_at, NOW()) AS elapsed, r.name AS restaurant_name
       FROM orders o JOIN restaurants r ON r.id = o.restaurant_id
      WHERE o.id = ? AND o.user_id = ?`,
    [orderId, userId],
  );
  if (!rows.length) throw new HttpError(404, 'order_not_found', 'No such order');
  return rows[0];
}

export async function trackOrder(userId, orderId) {
  return present(pool, await loadOrder(userId, orderId));
}

export async function listOrders(userId) {
  const [rows] = await pool.query('SELECT id FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 10', [userId]);
  const out = [];
  for (const r of rows) out.push(await trackOrder(userId, r.id));
  return out;
}

// Step 2 of ordering. GUARDRAIL 7: no valid confirmation ID, no order.
export async function placeOrder(userId, confirmationId, { confirmLarge = false } = {}) {
  const conn = await pool.getConnection();
  let newOrderId;
  try {
    await conn.beginTransaction();

    const [rows] = await conn.query(
      `SELECT id, cart_hash, used_at, (expires_at > NOW()) AS still_valid
         FROM confirmations WHERE id = ? AND user_id = ? FOR UPDATE`,
      [confirmationId, userId],
    );
    if (!rows.length) {
      throw new HttpError(400, 'invalid_confirmation', 'Unknown confirmation_id. Call preview_order first.');
    }
    const c = rows[0];
    if (c.used_at) throw new HttpError(409, 'confirmation_used', 'This confirmation was already used');
    if (!c.still_valid) throw new HttpError(400, 'confirmation_expired', 'Confirmation expired. Call preview_order again.');

    // Everything is checked again NOW, not trusted from the preview
    const view = await viewCart(userId, conn);
    if (!view.items.length) throw new HttpError(400, 'cart_empty', 'Your cart is empty');
    if (view.blocking_issues.length) {
      throw new HttpError(409, 'cart_not_orderable', view.blocking_issues.join('; '));
    }
    if (cartHash(userId, view) !== c.cart_hash) {
      throw new HttpError(409, 'cart_changed', 'Your cart changed after the preview. Call preview_order again.');
    }
    // GUARDRAIL 3: big orders need a second confirmation
    if (view.total > LARGE_ORDER_LIMIT && !confirmLarge) {
      throw new HttpError(409, 'large_order_needs_confirmation',
        `Total Rs ${view.total} is above Rs ${LARGE_ORDER_LIMIT}. Ask the user to confirm again, then retry with confirm_large_order=true.`);
    }

    const [result] = await conn.query(
      `INSERT INTO orders (user_id, restaurant_id, status, total, delivery_address, eta_minutes, confirmation_id)
       VALUES (?, ?, 'PLACED', ?, ?, ?, ?)`,
      [userId, view.restaurant.id, view.total, view.delivery_address, view.eta_minutes, c.id],
    );
    newOrderId = result.insertId;
    await conn.query(
      'INSERT INTO order_items (order_id, dish_id, name, unit_price, quantity) VALUES ?',
      [view.items.map((i) => [newOrderId, i.dish_id, i.name, i.unit_price, i.quantity])],
    );
    await conn.query('UPDATE confirmations SET used_at = NOW() WHERE id = ?', [c.id]);
    await conn.query('DELETE FROM cart_items WHERE user_id = ?', [userId]);
    await conn.query('UPDATE carts SET restaurant_id = NULL WHERE user_id = ?', [userId]);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  return trackOrder(userId, newOrderId);
}

export async function cancelOrder(userId, orderId) {
  const o = await loadOrder(userId, orderId);
  const current = await present(pool, o);
  if (current.status === 'CANCELLED') throw new HttpError(409, 'already_cancelled', 'Order is already cancelled');
  if (!current.can_cancel) {
    throw new HttpError(409, 'cannot_cancel', `Order is ${current.status} and can no longer be cancelled`);
  }
  await pool.query("UPDATE orders SET status = 'CANCELLED' WHERE id = ? AND user_id = ?", [orderId, userId]);
  return trackOrder(userId, orderId);
}

// Testing helper: moves your own order to the next stage
export async function advanceOrder(userId, orderId) {
  const current = await present(pool, await loadOrder(userId, orderId));
  if (current.status === 'CANCELLED' || current.status === 'DELIVERED') {
    throw new HttpError(409, 'cannot_advance', `Order is already ${current.status}`);
  }
  const next = FLOW[FLOW.indexOf(current.status) + 1];
  await pool.query('UPDATE orders SET status = ? WHERE id = ? AND user_id = ?', [next, orderId, userId]);
  return trackOrder(userId, orderId);
}