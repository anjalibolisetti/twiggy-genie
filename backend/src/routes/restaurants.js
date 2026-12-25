import { Router } from 'express';
import { z } from 'zod';
import { authOptional, } from '../lib/auth.js';
import { getProfile } from '../services/users.js';
import { buildContext, searchRestaurants, getMenu, getDish } from '../services/restaurants.js';

const router = Router();
router.use(authOptional);

const num = z.coerce.number();
const searchSchema = z.object({
  q: z.string().trim().max(100).optional(),
  cuisine: z.string().trim().max(50).optional(),
  city: z.string().trim().max(50).optional(),
  diet: z.string().optional(),
  exclude_allergens: z.string().optional(), // comma separated: peanuts,dairy
  max_price: num.positive().max(100000).optional(),
  min_rating: num.min(0).max(5).optional(),
  max_eta_minutes: num.positive().max(300).optional(),
  min_spice: num.int().min(0).max(5).optional(),
  max_spice: num.int().min(0).max(5).optional(),
  include_closed: z.enum(['true', 'false']).optional(),
  limit: num.int().min(1).max(25).optional(),
});

const menuSchema = z.object({
  city: z.string().trim().max(50).optional(),
  diet: z.string().optional(),
  exclude_allergens: z.string().optional(),
  max_price: num.positive().max(100000).optional(),
  min_spice: num.int().min(0).max(5).optional(),
  max_spice: num.int().min(0).max(5).optional(),
});

const splitList = (s) => (s ? s.split(',').map((x) => x.trim()).filter(Boolean) : []);

async function contextFrom(req, q) {
  const profile = req.userId ? await getProfile(req.userId) : null;
  return buildContext(profile, {
    city: q.city, diet: q.diet, exclude_allergens: splitList(q.exclude_allergens),
  });
}

router.get('/restaurants', async (req, res) => {
  const q = searchSchema.parse(req.query);
  const ctx = await contextFrom(req, q);
  res.json(await searchRestaurants(ctx, { ...q, include_closed: q.include_closed === 'true' }));
});

router.get('/restaurants/:id/menu', async (req, res) => {
  const q = menuSchema.parse(req.query);
  const ctx = await contextFrom(req, q);
  res.json(await getMenu(ctx, req.params.id, q));
});

router.get('/dishes/:id', async (req, res) => {
  const q = menuSchema.parse(req.query);
  const ctx = await contextFrom(req, q);
  res.json(await getDish(ctx, req.params.id));
});

export default router;