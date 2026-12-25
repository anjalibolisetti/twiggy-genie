import { Router } from 'express';
import { z } from 'zod';
import { authRequired } from '../lib/auth.js';
import { viewCart, addToCart, clearCart, previewOrder } from '../services/cart.js';

const router = Router();
router.use('/cart', authRequired);

const dishId = z.string().trim().min(1).max(10);
const addSchema = z.object({
  dish_id: dishId,
  quantity: z.coerce.number().int().min(0).max(20).default(1),
  mode: z.enum(['add', 'set']).default('add'),
  max_total: z.coerce.number().positive().optional(),
});

router.get('/cart', async (req, res) => res.json(await viewCart(req.userId)));

router.post('/cart/items', async (req, res) => {
  res.json(await addToCart(req.userId, addSchema.parse(req.body)));
});

router.put('/cart/items/:dishId', async (req, res) => {
  const { quantity } = z.object({ quantity: z.coerce.number().int().min(0).max(20) }).parse(req.body);
  res.json(await addToCart(req.userId, { dish_id: dishId.parse(req.params.dishId), quantity, mode: 'set' }));
});

router.delete('/cart/items/:dishId', async (req, res) => {
  res.json(await addToCart(req.userId, { dish_id: dishId.parse(req.params.dishId), quantity: 0, mode: 'set' }));
});

router.delete('/cart', async (req, res) => res.json(await clearCart(req.userId)));

export default router;