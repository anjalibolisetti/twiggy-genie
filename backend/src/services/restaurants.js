import { pool } from '../db.js';
import { HttpError } from '../lib/errors.js';
import { distanceKm, etaMinutes } from '../lib/eta.js';
import { strictestDiet, safeClause, dishProblems } from '../lib/safety.js';
import { normalizeAllergens, normalizeDiet, ALLERGENS } from '../lib/normalize.js';
import { resolveCity } from './users.js';

// Works out WHO is asking and WHERE: profile + optional extra restrictions from the request
export async function buildContext(profile, opts = {}) {
  let diet = profile?.diet ?? 'nonveg';
  if (opts.diet) {
    const asked = normalizeDiet(opts.diet);
    if (!asked) throw new HttpError(400, 'invalid_diet', 'diet must be one of: veg, nonveg, jain, eggetarian');
    diet = strictestDiet(diet, asked);
  }
  const allergens = new Set(profile?.allergens ?? []);
  if (opts.exclude_allergens?.length) {
    const { allergens: extra, unknown } = normalizeAllergens(opts.exclude_allergens);
    if (unknown.length) {
      throw new HttpError(400, 'invalid_allergen', `Unknown allergen(s): ${unknown.join(', ')}. Supported: ${ALLERGENS.join(', ')}`);
    }
    extra.forEach((a) => allergens.add(a));
  }
  let place;
  if (opts.city) place = await resolveCity(opts.city);
  else if (profile) place = { city: profile.city, lat: profile.lat, lng: profile.lng };
  else throw new HttpError(400, 'city_required', 'Provide a city, or log in');
  return { diet, allergens: [...allergens], city: place.city, lat: place.lat, lng: place.lng };
}

async function allergenMap(dishIds) {
  const map = new Map();
  if (!dishIds.length) return map;
  const [rows] = await pool.query('SELECT dish_id, allergen FROM dish_allergens WHERE dish_id IN (?)', [dishIds]);
  for (const r of rows) {
    if (!map.has(r.dish_id)) map.set(r.dish_id, []);
    map.get(r.dish_id).push(r.allergen);
  }
  return map;
}

const round1 = (n) => Math.round(n * 10) / 10;

export async function searchRestaurants(ctx, f = {}) {
  const safe = safeClause(ctx.diet, ctx.allergens);
  const where = ['r.city = ?', safe.sql];
  const params = [ctx.city, ...safe.params];
  if (!f.include_closed) where.push('r.is_open = 1');
  if (f.cuisine) { where.push('r.cuisine = ?'); params.push(f.cuisine); }
  if (f.min_rating !== undefined) { where.push('r.rating >= ?'); params.push(f.min_rating); }
  if (f.max_price !== undefined) { where.push('d.price <= ?'); params.push(f.max_price); }
  if (f.min_spice !== undefined) { where.push('d.spice_level >= ?'); params.push(f.min_spice); }
  if (f.max_spice !== undefined) { where.push('d.spice_level <= ?'); params.push(f.max_spice); }
  if (f.q) {
    for (const word of f.q.split(/\s+/).filter(Boolean).slice(0, 5)) {
      where.push('(d.name LIKE ? OR r.name LIKE ? OR r.cuisine LIKE ?)');
      params.push(`%${word}%`, `%${word}%`, `%${word}%`);
    }
  }

  const [rows] = await pool.query(
    `SELECT d.id AS dish_id, d.name AS dish_name, d.veg_type, d.jain_friendly, d.spice_level,
            d.price, d.prep_minutes, d.rating AS dish_rating,
            r.id AS restaurant_id, r.name AS restaurant_name, r.cuisine, r.rating,
            r.lat, r.lng, r.is_open, r.open_hours, r.price_band
       FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
      WHERE ${where.join(' AND ')}`,
    params,
  );

  const byRestaurant = new Map();
  for (const row of rows) {
    const km = distanceKm(ctx.lat, ctx.lng, row.lat, row.lng);
    const eta = etaMinutes(row.prep_minutes, km);
    if (f.max_eta_minutes !== undefined && eta > f.max_eta_minutes) continue;
    let r = byRestaurant.get(row.restaurant_id);
    if (!r) {
      r = {
        id: row.restaurant_id, name: row.restaurant_name, cuisine: row.cuisine,
        rating: row.rating, is_open: Boolean(row.is_open), open_hours: row.open_hours,
        price_band: row.price_band, distance_km: round1(km), eta_minutes: eta, dishes: [],
      };
      byRestaurant.set(row.restaurant_id, r);
    }
    r.eta_minutes = Math.min(r.eta_minutes, eta);
    r.dishes.push({
      id: row.dish_id, name: row.dish_name, veg_type: row.veg_type,
      jain_friendly: Boolean(row.jain_friendly), spice_level: row.spice_level,
      price: row.price, prep_minutes: row.prep_minutes, rating: row.dish_rating, eta_minutes: eta,
    });
  }

  const limit = f.limit ?? 10;
  const restaurants = [...byRestaurant.values()]
    .sort((a, b) => b.rating - a.rating || a.eta_minutes - b.eta_minutes)
    .slice(0, limit);

  const top = restaurants.map((r) => ({
    ...r,
    matching_dish_count: r.dishes.length,
    dishes: [...r.dishes].sort((a, b) => b.rating - a.rating).slice(0, 3),
  }));
  const amap = await allergenMap(top.flatMap((r) => r.dishes.map((d) => d.id)));
  for (const r of top) for (const d of r.dishes) d.allergens = amap.get(d.id) ?? [];

  return {
    count: top.length,
    applied: { city: ctx.city, diet: ctx.diet, excluded_allergens: ctx.allergens },
    restaurants: top.map(({ dishes, ...rest }) => ({ ...rest, matching_dishes: dishes })),
  };
}

export async function getMenu(ctx, restaurantId, f = {}) {
  const [rs] = await pool.query(
    'SELECT id, name, city, cuisine, rating, lat, lng, is_open, open_hours, price_band FROM restaurants WHERE id = ?',
    [restaurantId],
  );
  if (!rs.length) throw new HttpError(404, 'restaurant_not_found', 'No such restaurant');
  const r = rs[0];
  const km = distanceKm(ctx.lat, ctx.lng, r.lat, r.lng);

  const [dishes] = await pool.query('SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY name', [restaurantId]);
  const amap = await allergenMap(dishes.map((d) => d.id));

  let hidden = 0;
  const menu = [];
  for (const d of dishes) {
    const dish = { ...d, jain_friendly: Boolean(d.jain_friendly), allergens: amap.get(d.id) ?? [] };
    if (dishProblems(ctx, dish).length) { hidden += 1; continue; }
    if (f.max_price !== undefined && d.price > f.max_price) continue;
    if (f.min_spice !== undefined && d.spice_level < f.min_spice) continue;
    if (f.max_spice !== undefined && d.spice_level > f.max_spice) continue;
    menu.push({
      id: d.id, name: d.name, veg_type: d.veg_type, jain_friendly: dish.jain_friendly,
      spice_level: d.spice_level, price: d.price, prep_minutes: d.prep_minutes,
      rating: d.rating, allergens: dish.allergens, eta_minutes: etaMinutes(d.prep_minutes, km),
    });
  }
  return {
    restaurant: {
      id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, rating: r.rating,
      is_open: Boolean(r.is_open), open_hours: r.open_hours, price_band: r.price_band,
      distance_km: round1(km),
    },
    hidden_unsafe_dishes: hidden, // dishes removed because of your diet or allergens
    dishes: menu,
  };
}

export async function getDish(ctx, dishId) {
  const [rows] = await pool.query(
    `SELECT d.*, r.name AS restaurant_name, r.is_open, r.lat, r.lng
       FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE d.id = ?`,
    [dishId],
  );
  if (!rows.length) throw new HttpError(404, 'dish_not_found', 'No such dish');
  const d = rows[0];
  const amap = await allergenMap([d.id]);
  const dish = { ...d, jain_friendly: Boolean(d.jain_friendly), allergens: amap.get(d.id) ?? [] };
  const problems = dishProblems(ctx, dish);
  return {
    id: d.id, name: d.name, restaurant_id: d.restaurant_id, restaurant_name: d.restaurant_name,
    restaurant_open: Boolean(d.is_open), veg_type: d.veg_type, jain_friendly: dish.jain_friendly,
    spice_level: d.spice_level, price: d.price, prep_minutes: d.prep_minutes, rating: d.rating,
    allergens: dish.allergens,
    eta_minutes: etaMinutes(d.prep_minutes, distanceKm(ctx.lat, ctx.lng, d.lat, d.lng)),
    safe_for_you: problems.length === 0,
    problems,
  };
}