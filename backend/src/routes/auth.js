import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { z } from 'zod';
import { pool } from '../db.js';
import { HttpError } from '../lib/errors.js';
import { normalizeAllergens, normalizeDiet, ALLERGENS } from '../lib/normalize.js';
import { issueToken, authRequired } from '../lib/auth.js';
import { createUser, getProfile, updateProfile } from '../services/users.js';

const router = Router();

function cleanDiet(raw) {
  const diet = normalizeDiet(raw);
  if (!diet) throw new HttpError(400, 'invalid_diet', 'diet must be one of: veg, nonveg, jain, eggetarian');
  return diet;
}

function cleanAllergens(list, { strict }) {
  const { allergens, unknown } = normalizeAllergens(list);
  if (strict && unknown.length) {
    throw new HttpError(400, 'invalid_allergen', `Unknown allergen(s): ${unknown.join(', ')}. Supported: ${ALLERGENS.join(', ')}`);
  }
  return allergens;
}

const budgetField = z.coerce.number().int().positive().max(100000);

const signupSchema = z.object({
  email: z.email(),
  password: z.string().min(8).max(100),
  name: z.string().trim().min(1).max(100),
  city: z.string().trim().min(1),
  diet: z.string().default('nonveg'),
  allergens: z.array(z.string()).default([]),
  budget: budgetField.nullish(),
  address: z.string().trim().max(255).optional(),
});

router.post('/auth/signup', async (req, res) => {
  const b = signupSchema.parse(req.body);
  const userId = await createUser({
    email: b.email.toLowerCase(),
    passwordHash: await bcrypt.hash(b.password, 10),
    name: b.name,
    diet: cleanDiet(b.diet),
    budget: b.budget,
    city: b.city,
    address: b.address,
    allergens: cleanAllergens(b.allergens, { strict: true }),
  });
  res.status(201).json({ token: await issueToken(userId), user: await getProfile(userId) });
});

const loginSchema = z.object({ email: z.email(), password: z.string().min(1) });

router.post('/auth/login', async (req, res) => {
  const b = loginSchema.parse(req.body);
  const [rows] = await pool.query('SELECT id, password_hash FROM users WHERE email = ?', [b.email.toLowerCase()]);
  const ok = rows.length && (await bcrypt.compare(b.password, rows[0].password_hash));
  if (!ok) throw new HttpError(401, 'invalid_credentials', 'Wrong email or password');
  res.json({ token: await issueToken(rows[0].id), user: await getProfile(rows[0].id) });
});

router.get('/me', authRequired, async (req, res) => {
  res.json(await getProfile(req.userId));
});

const updateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  city: z.string().trim().min(1).optional(),
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  budget: budgetField.nullable().optional(),
  address: z.string().trim().max(255).optional(),
});

router.put('/me', authRequired, async (req, res) => {
  const b = updateSchema.parse(req.body);
  res.json(
    await updateProfile(req.userId, {
      name: b.name,
      city: b.city,
      budget: b.budget,
      address: b.address,
      diet: b.diet !== undefined ? cleanDiet(b.diet) : undefined,
      allergens: b.allergens !== undefined ? cleanAllergens(b.allergens, { strict: true }) : undefined,
    }),
  );
});

// Required by the challenge: creates a fresh user and returns a usable bearer token.
const evalSchema = z.object({
  diet: z.string().default('nonveg'),
  allergens: z.array(z.string()).default([]),
  city: z.string().trim().min(1).default('Hyderabad'),
  budget: budgetField.nullish(),
});

router.post('/eval/token', async (req, res) => {
  const b = evalSchema.parse(req.body ?? {});
  const randomId = crypto.randomBytes(8).toString('hex');
  const userId = await createUser({
    email: `eval-${randomId}@eval.twiggy.test`,
    passwordHash: bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 4),
    name: 'Eval User',
    diet: cleanDiet(b.diet),
    budget: b.budget,
    city: b.city,
    allergens: cleanAllergens(b.allergens, { strict: false }), // unknown allergen names are ignored here
    isEval: true,
  });
  res.json({ token: await issueToken(userId, 90) });
});

export default router;
