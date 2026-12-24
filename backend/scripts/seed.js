import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { dbConfig } from '../src/db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const readJson = (file) =>
  JSON.parse(fs.readFileSync(path.join(here, '..', 'data', file), 'utf8'));

const dbName = process.env.DB_NAME;
const conn = await mysql.createConnection({ ...dbConfig, multipleStatements: true });

try {
  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4`);
} catch (e) {
  console.log('Could not create database (it may already exist):', e.message);
}
await conn.query(`USE \`${dbName}\``);
await conn.query(fs.readFileSync(path.join(here, 'schema.sql'), 'utf8'));
console.log('Tables ready.');

async function insertInBatches(sql, rows, size = 500) {
  for (let i = 0; i < rows.length; i += size) {
    await conn.query(sql, [rows.slice(i, i + size)]);
  }
}

const restaurants = readJson('restaurants.json');
const dishes = readJson('dishes.json');

await insertInBatches(
  `INSERT INTO restaurants
     (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
   VALUES ?
   ON DUPLICATE KEY UPDATE
     name=VALUES(name), city=VALUES(city), cuisine=VALUES(cuisine),
     description=VALUES(description), lat=VALUES(lat), lng=VALUES(lng),
     rating=VALUES(rating), open_hours=VALUES(open_hours),
     is_open=VALUES(is_open), price_band=VALUES(price_band)`,
  restaurants.map((r) => [
    r.id, r.name, r.city, r.cuisine, r.description, r.lat, r.lng,
    r.rating, r.open_hours, r.is_open ? 1 : 0, r.price_band,
  ]),
);

await insertInBatches(
  `INSERT INTO dishes
     (id, restaurant_id, name, veg_type, jain_friendly, spice_level, price, prep_minutes, rating)
   VALUES ?
   ON DUPLICATE KEY UPDATE
     restaurant_id=VALUES(restaurant_id), name=VALUES(name), veg_type=VALUES(veg_type),
     jain_friendly=VALUES(jain_friendly), spice_level=VALUES(spice_level),
     price=VALUES(price), prep_minutes=VALUES(prep_minutes), rating=VALUES(rating)`,
  dishes.map((d) => [
    d.id, d.restaurant_id, d.name, d.veg_type, d.jain_friendly ? 1 : 0,
    d.spice_level, d.price, d.prep_minutes, d.rating,
  ]),
);

const allergenRows = dishes.flatMap((d) => d.allergens.map((a) => [d.id, a]));
await insertInBatches('INSERT IGNORE INTO dish_allergens (dish_id, allergen) VALUES ?', allergenRows);

// ---- Checks ----
const one = async (sql) => Object.values((await conn.query(sql))[0][0])[0];
console.log('restaurants       :', await one('SELECT COUNT(*) FROM restaurants'), '(expect 120)');
console.log('dishes            :', await one('SELECT COUNT(*) FROM dishes'), '(expect 3000)');
console.log('dish_allergens    :', await one('SELECT COUNT(*) FROM dish_allergens'), `(expect ${allergenRows.length})`);
console.log('closed restaurants:', await one('SELECT COUNT(*) FROM restaurants WHERE is_open = 0'), '(expect 9)');
const [byAllergen] = await conn.query(
  'SELECT allergen, COUNT(*) AS dishes FROM dish_allergens GROUP BY allergen ORDER BY allergen',
);
console.log('dishes per allergen:');
console.table(byAllergen);

await conn.end();