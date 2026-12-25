import { createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { pool } from '../db.js';
import { hashToken } from '../lib/auth.js';
import { buildMcpServer } from './tools.js';

// A fresh MCP server is built for every request (stateless), so nothing is shared between users.
const node = toNodeHandler(createMcpHandler(() => buildMcpServer()));

// Bearer-token gate for /mcp. The verified user id travels to the tools as authInfo.
export async function mcpAuth(req, res, next) {
  const deny = (message) =>
    res
      .status(401)
      .set('WWW-Authenticate', 'Bearer realm="twiggy-genie"')
      .json({ error: 'unauthorized', message });

  const match = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
  if (!match) return deny('Missing bearer token');

  const [rows] = await pool.query(
    'SELECT user_id FROM auth_tokens WHERE token_hash = ? AND expires_at > NOW()',
    [hashToken(match[1])],
  );
  if (!rows.length) return deny('Invalid or expired token');

  req.auth = {
    token: match[1],
    clientId: String(rows[0].user_id),
    scopes: ['mcp'],
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    extra: { userId: rows[0].user_id },
  };
  next();
}

export function mcpEndpoint(req, res, next) {
  Promise.resolve(node(req, res, req.body)).catch(next);
}