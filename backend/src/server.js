import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { ZodError } from 'zod';
import { pool } from './db.js';
import authRoutes from './routes/auth.js';
import restaurantRoutes from './routes/restaurants.js';
import cartRoutes from './routes/cart.js';
import orderRoutes from './routes/orders.js';
import chatRoutes from './routes/chat.js';
import { mcpAuth, mcpEndpoint } from './mcp/index.js';

const app = express();

app.use(cors({ origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : true }));
app.use(express.json({ limit: '100kb' }));

app.get('/health', async (req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok' });
});
app.get('/', (req, res) => {
  res.json({
    name: 'Twiggy Genie API',
    status: 'running',
    health: '/health',
    mcp_endpoint: '/mcp (Streamable HTTP, bearer token)',
    eval_token: 'POST /api/eval/token',
  });
});

app.use('/api', authRoutes);
app.use('/api', restaurantRoutes);
app.use('/api', cartRoutes);
app.use('/api', orderRoutes);
app.use('/api', chatRoutes);
app.all('/mcp', mcpAuth, mcpEndpoint);

app.use((req, res) => res.status(404).json({ error: 'not_found' }));

// One place that turns every error into a clean JSON response
app.use((err, req, res, next) => {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'validation_error',
      details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  if (err.status) return res.status(err.status).json({ error: err.code || 'error', message: err.message });
  console.error(err);
  res.status(500).json({ error: 'internal_error' });
});

const port = Number(process.env.PORT || 4000);
app.listen(port, () => console.log(`Twiggy API running on http://localhost:${port}`));