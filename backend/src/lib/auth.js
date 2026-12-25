import crypto from 'node:crypto';
import { pool } from '../db.js';
import { HttpError } from './errors.js';

export const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

export async function issueToken(userId, days = 30) {
  const token = 'tg_' + crypto.randomBytes(32).toString('hex');
  await pool.query(
    'INSERT INTO auth_tokens (token_hash, user_id, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? DAY))',
    [hashToken(token), userId, days],
  );
  return token;
}

// Put this before any route that needs a logged-in user
export async function authRequired(req, res, next) {
  const match = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
  if (!match) throw new HttpError(401, 'unauthorized', 'Missing bearer token');
  const [rows] = await pool.query(
    'SELECT user_id FROM auth_tokens WHERE token_hash = ? AND expires_at > NOW()',
    [hashToken(match[1])],
  );
  if (!rows.length) throw new HttpError(401, 'unauthorized', 'Invalid or expired token');
  req.userId = rows[0].user_id; // every later query uses THIS id, never one sent by the client
  next();
}
// For public pages: no token is fine, but a wrong token is still rejected
export async function authOptional(req, res, next) {
  if (!req.headers.authorization) {
    req.userId = null;
    return next();
  }
  return authRequired(req, res, next);
}