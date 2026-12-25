import { GoogleGenAI } from '@google/genai';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { pool } from '../db.js';
import { HttpError } from '../lib/errors.js';
import { SYSTEM_PROMPT } from './prompt.js';

const MAX_STEPS = 8;
const model = () => process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const mcpUrl = () => process.env.MCP_INTERNAL_URL || `http://127.0.0.1:${process.env.PORT || 4000}/mcp`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let aiClient;
function getAi() {
  if (!process.env.GEMINI_API_KEY) {
    throw new HttpError(500, 'ai_not_configured', 'GEMINI_API_KEY is not set on the server');
  }
  aiClient ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return aiClient;
}

// ---------- confirmation gate (host-side safety, on top of the backend checks) ----------

const sessions = new Map(); // "userId:sessionId" -> { turn, preview }
function getState(userId, sessionId) {
  const key = `${userId}:${sessionId}`;
  if (!sessions.has(key)) {
    if (sessions.size > 5000) sessions.delete(sessions.keys().next().value);
    sessions.set(key, { turn: 0, preview: null });
  }
  return sessions.get(key);
}

const YES = /^\s*(yes|yeah|yep|yup|y|confirm|confirmed|ok|okay|sure|go ahead|place( the| my)? order|please do|do it|haan|ha|han|avunu|sare)\b/i;
const NO = /\b(no|not|don'?t|dont|cancel|stop|wait|nahi|nahin|vaddu)\b/i;
export function isAffirmative(text) {
  const t = String(text).trim();
  return t.length <= 50 && YES.test(t) && !NO.test(t);
}

function checkPlaceOrderGate(state) {
  const p = state.preview;
  if (!p) {
    return { ok: false, message: 'There is no order preview yet. Call preview_order, show the cart and ask the user to confirm.' };
  }
  const needed = p.requiresExtra ? 2 : 1;
  if (p.affirmations < needed) {
    return {
      ok: false,
      message: p.requiresExtra
        ? `The total is above ₹2000, so the user must confirm twice. Confirmations so far: ${p.affirmations} of 2. Ask the user to confirm again.`
        : 'The user has not said yes to the preview yet. Show the cart and ask for an explicit yes. Do not call place_order in the same turn as preview_order.',
    };
  }
  // The model cannot choose these values: the host supplies them.
  return { ok: true, args: { confirmation_id: p.id, confirm_large_order: p.requiresExtra } };
}

// ---------- small helpers ----------

function parseResult(r) {
  if (r.structuredContent) return r.structuredContent;
  const text = r.content?.[0]?.text ?? '';
  try { return JSON.parse(text); } catch { return { raw: text }; }
}

function summarize(name, ok, d) {
  if (!ok) return d.message ?? d.error ?? 'failed';
  switch (name) {
    case 'search_restaurants': return `${d.count} restaurants found`;
    case 'get_menu': return `${d.dishes?.length ?? 0} safe dishes (${d.hidden_unsafe_dishes} hidden for your diet/allergens)`;
    case 'add_to_cart':
    case 'view_cart': return `${d.item_count} items, ₹${d.total}`;
    case 'preview_order': return `Preview ready, total ₹${d.cart?.total}`;
    case 'place_order': return `Order #${d.order_id} ${d.status}`;
    case 'track_order':
    case 'cancel_order': return `Order #${d.order_id}: ${d.status}`;
    default: return 'done';
  }
}

async function streamWithRetry(ai, params) {
  const fallback = process.env.GEMINI_FALLBACK_MODEL; // optional second model
  const models = [params.model, ...(fallback && fallback !== params.model ? [fallback] : [])];
  let firstError;
  for (const m of models) {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        return await ai.models.generateContentStream({ ...params, model: m });
      } catch (e) {
        firstError ??= e; // we report the main model's error, not the fallback's
        const code = Number(e?.status ?? e?.code);
        if (![429, 500, 503].includes(code)) break; // real error: try the next model, no retries
        console.warn(`Gemini model ${m} busy (${code}), attempt ${attempt + 1}`);
        if (attempt < 3) await sleep(2000 * 2 ** attempt); // waits 2s, 4s, 8s
      }
    }
  }
  throw firstError;
}

// ---------- conversation memory (stored in MySQL) ----------

async function loadHistory(userId, sessionId) {
  const [rows] = await pool.query(
    'SELECT content FROM chat_messages WHERE user_id = ? AND session_id = ? ORDER BY id DESC LIMIT 60',
    [userId, sessionId],
  );
  const msgs = rows.reverse().map((r) => JSON.parse(r.content));
  // The history must start with a plain user message, never in the middle of a tool call.
  const isPlainUser = (m) => m.role === 'user' && m.parts?.some((p) => p.text) && !m.parts.some((p) => p.functionResponse);
  while (msgs.length && !isPlainUser(msgs[0])) msgs.shift();
  return msgs;
}

function shrink(content) {
  return {
    ...content,
    parts: content.parts.map((p) => {
      if (p.functionResponse) return { ...p, functionResponse: { ...p.functionResponse, response: { output: { note: 'large result omitted' } } } };
      if (p.text && p.text.length > 20000) return { ...p, text: p.text.slice(0, 20000) };
      return p;
    }),
  };
}

async function persist(userId, sessionId, contents) {
  for (const c of contents) {
    let s = JSON.stringify(c);
    if (s.length > 60000) s = JSON.stringify(shrink(c));
    await pool.query(
      'INSERT INTO chat_messages (user_id, session_id, role, content) VALUES (?, ?, ?, ?)',
      [userId, sessionId, c.role === 'model' ? 'assistant' : 'user', s],
    );
  }
}

// ---------- running one tool ----------

async function executeTool(mcp, state, call, emit) {
  const name = call.name;
  let args = call.args ?? {};
  emit('tool_call', { id: call.id ?? null, name, args });

  let ok = false;
  let data;

  if (name === 'place_order') {
    const gate = checkPlaceOrderGate(state);
    if (!gate.ok) {
      data = { error: 'user_confirmation_required', message: gate.message };
      emit('tool_result', { id: call.id ?? null, name, ok: false, summary: gate.message, data });
      return { ok, data };
    }
    args = gate.args;
  }

  try {
    const r = await mcp.callTool({ name, arguments: args });
    ok = !r.isError;
    data = parseResult(r);
  } catch (e) {
    data = { error: 'tool_failed', message: String(e?.message ?? e).slice(0, 300) };
  }

  if (ok) {
    if (name === 'preview_order') {
      state.preview = { id: data.confirmation_id, turn: state.turn, requiresExtra: data.requires_extra_confirmation, affirmations: 0 };
    }
    if (name === 'add_to_cart' || name === 'place_order') state.preview = null; // cart changed or order done
  }

  emit('tool_result', { id: call.id ?? null, name, ok, summary: summarize(name, ok, data), data });
  if (ok && ['add_to_cart', 'view_cart'].includes(name)) emit('cart', data);
  if (ok && name === 'preview_order') emit('cart', data.cart);
  if (ok && name === 'place_order') emit('cart', { items: [], item_count: 0, total: 0 });
  if (ok && ['place_order', 'track_order', 'cancel_order'].includes(name)) emit('order', data);
  return { ok, data };
}

// ---------- the agent loop ----------

export async function runGenie({ userId, token, sessionId, message, emit = () => {} }) {
  const ai = getAi();
  const state = getState(userId, sessionId);
  state.turn += 1;
  if (state.preview && state.preview.turn < state.turn && isAffirmative(message)) state.preview.affirmations += 1;

  const mcp = new Client({ name: 'genie-agent', version: '1.0.0' });
  await mcp.connect(
    new StreamableHTTPClientTransport(new URL(mcpUrl()), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );

  const usage = { input: 0, output: 0 };
  let toolCalls = 0;
  let fullText = '';

  try {
    const { tools } = await mcp.listTools();
    const declarations = tools.map((t) => {
      const { $schema, ...schema } = t.inputSchema ?? {};
      return { name: t.name, description: t.description, parametersJsonSchema: schema };
    });

    const history = await loadHistory(userId, sessionId);
    const userContent = { role: 'user', parts: [{ text: message }] };
    const contents = [...history, userContent];
    const newContents = [userContent];

    for (let step = 0; step < MAX_STEPS; step += 1) {
      const stream = await streamWithRetry(ai, {
        model: model(),
        contents,
        config: {
          systemInstruction: SYSTEM_PROMPT,
          tools: [{ functionDeclarations: declarations }],
          temperature: 0.3,
        },
      });

      const parts = [];
      const calls = [];
      let lastUsage;
      for await (const chunk of stream) {
        if (chunk.usageMetadata) lastUsage = chunk.usageMetadata;
        for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
          parts.push(part);
          if (part.text && !part.thought) {
            fullText += part.text;
            emit('text', { delta: part.text });
          }
          if (part.functionCall) calls.push(part.functionCall);
        }
      }
      usage.input += lastUsage?.promptTokenCount ?? 0;
      usage.output += lastUsage?.candidatesTokenCount ?? 0;

      if (!parts.length) {
        const fallback = 'Sorry, I could not answer that. Could you rephrase?';
        fullText += fallback;
        emit('text', { delta: fallback });
        newContents.push({ role: 'model', parts: [{ text: fallback }] });
        break;
      }

      const modelContent = { role: 'model', parts };
      contents.push(modelContent);
      newContents.push(modelContent);
      if (!calls.length) break;

      const responseParts = [];
      for (const call of calls) {
        toolCalls += 1;
        const { ok, data } = await executeTool(mcp, state, call, emit);
        responseParts.push({
          functionResponse: {
            name: call.name,
            ...(call.id ? { id: call.id } : {}),
            response: ok ? { output: data } : { error: data },
          },
        });
      }
      const responseContent = { role: 'user', parts: responseParts };
      contents.push(responseContent);
      newContents.push(responseContent);
    }

    await persist(userId, sessionId, newContents);
    return { text: fullText, toolCalls, usage };
  } finally {
    await mcp.close().catch(() => {});
  }
}