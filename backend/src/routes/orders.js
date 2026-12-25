import { Router } from 'express';
import { z } from 'zod';
import { authRequired } from '../lib/auth.js';
import { previewOrder } from '../services/cart.js';
import { placeOrder, trackOrder, listOrders, cancelOrder, advanceOrder } from '../services/orders.js';

const router = Router();
router.use('/orders', authRequired);

const orderId = z.coerce.number().int().positive();

router.post('/orders/preview', async (req, res) => res.json(await previewOrder(req.userId)));

router.post('/orders', async (req, res) => {
  const b = z.object({
    confirmation_id: z.string().trim().min(1).max(60),
    confirm_large_order: z.boolean().default(false),
  }).parse(req.body);
  res.status(201).json(await placeOrder(req.userId, b.confirmation_id, { confirmLarge: b.confirm_large_order }));
});

router.get('/orders', async (req, res) => res.json({ orders: await listOrders(req.userId) }));
router.get('/orders/:id', async (req, res) => res.json(await trackOrder(req.userId, orderId.parse(req.params.id))));
router.post('/orders/:id/cancel', async (req, res) => res.json(await cancelOrder(req.userId, orderId.parse(req.params.id))));
router.post('/orders/:id/advance', async (req, res) => res.json(await advanceOrder(req.userId, orderId.parse(req.params.id))));

export default router;