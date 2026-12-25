import { pool } from '../db.js';
import { HttpError } from '../lib/errors.js';

// Users only give a city name; we use the centre of that city's restaurants as their location
export async function resolveCity(name) {
  const [rows] = await pool.query(
    'SELECT city, AVG(lat) AS lat, AVG(lng) AS lng FROM restaurants WHERE city = ? GROUP BY city',
    [name],
  );
  if (!rows.length) {
    const [cities] = await pool.query('SELECT DISTINCT city FROM restaurants ORDER BY city');
    throw new HttpError(400, 'unknown_city', `City not served. Available: ${cities.map((c) => c.city).join(', ')}`);
  }
  const r = rows[0];
  return { city: r.city, lat: Number(Number(r.lat).toFixed(6)), lng: Number(Number(r.lng).toFixed(6)) };
}

export async function createUser({ email, passwordHash, name, diet, budget, city, address, allergens, isEval = false }) {
  const place = await resolveCity(city);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query(
      `INSERT INTO users (email, password_hash, name, diet, default_budget, city, address_line, lat, lng, is_eval)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [email, passwordHash, name, diet, budget ?? null, place.city,
       address || `Home, ${place.city}`, place.lat, place.lng, isEval ? 1 : 0],
    );
    const id = result.insertId;
    if (allergens.length) {
      await conn.query('INSERT INTO user_allergens (user_id, allergen) VALUES ?', [allergens.map((a) => [id, a])]);
    }
    await conn.query('INSERT INTO carts (user_id) VALUES (?)', [id]);
    await conn.commit();
    return id;
  } catch (e) {
    await conn.rollback();
    if (e.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'email_taken', 'Email already registered');
    throw e;
  } finally {
    conn.release();
  }
}

export async function getProfile(userId) {
  const [rows] = await pool.query(
    `SELECT id, email, name, diet, default_budget, city, address_line, lat, lng FROM users WHERE id = ?`,
    [userId],
  );
  if (!rows.length) throw new HttpError(404, 'not_found', 'User not found');
  const [al] = await pool.query('SELECT allergen FROM user_allergens WHERE user_id = ? ORDER BY allergen', [userId]);
  return { ...rows[0], allergens: al.map((a) => a.allergen) };
}

export async function updateProfile(userId, patch) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const sets = [];
    const vals = [];
    const add = (col, val) => { sets.push(`${col} = ?`); vals.push(val); };
    if (patch.name !== undefined) add('name', patch.name);
    if (patch.diet !== undefined) add('diet', patch.diet);
    if (patch.budget !== undefined) add('default_budget', patch.budget);
    if (patch.address !== undefined) add('address_line', patch.address);
    if (patch.city !== undefined) {
      const place = await resolveCity(patch.city);
      add('city', place.city); add('lat', place.lat); add('lng', place.lng);
    }
    if (sets.length) await conn.query(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, [...vals, userId]);
    if (patch.allergens !== undefined) {
      await conn.query('DELETE FROM user_allergens WHERE user_id = ?', [userId]);
      if (patch.allergens.length) {
        await conn.query('INSERT INTO user_allergens (user_id, allergen) VALUES ?', [patch.allergens.map((a) => [userId, a])]);
      }
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  return getProfile(userId);
}