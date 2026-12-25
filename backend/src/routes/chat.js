import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { authRequired } from '../lib/auth.js';
import { HttpError } from '../lib/errors.js';
import { runGenie } from '../agent/genie.js';

const router = Router();

const chatSchema = z.object({
  message: z.string().trim().min(1).max(1000),
  session_id: z.string().trim().min(8).max(64),
});

// Streams the answer as Server-Sent Events: tool_call, tool_result, cart, order, text, done, error
router.post('/chat', authRequired, async (req, res) => {
  const body = chatSchema.parse(req.body);
  const token = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization)[1];

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  try {
    const out = await runGenie({
      userId: req.userId, token, sessionId: body.session_id, message: body.message, emit: send,
    });
    send('done', { tool_calls: out.toolCalls, usage: out.usage });
  } catch (e) {
    console.error('chat error:', e?.message ?? e);
    const message = e instanceof HttpError ? e.message : 'Genie had trouble answering. Please try again.';
    send('error', { message });
  } finally {
    res.end();
  }
});

// Restores the visible conversation after a page refresh
router.get('/chat/history', authRequired, async (req, res) => {
  const sessionId = z.string().trim().min(8).max(64).parse(req.query.session_id);
  const [rows] = await pool.query(
    'SELECT content FROM chat_messages WHERE user_id = ? AND session_id = ? ORDER BY id',
    [req.userId, sessionId],
  );
  const messages = [];
  for (const r of rows) {
    const c = JSON.parse(r.content);
    const text = (c.parts ?? []).filter((p) => p.text && !p.thought).map((p) => p.text).join('');
    if (text) messages.push({ role: c.role === 'model' ? 'assistant' : 'user', text });
  }
  res.json({ messages });
});

export default router;