import 'dotenv/config';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const base = process.env.MCP_BASE_URL || 'http://localhost:4000';
let failures = 0;
const check = (label, ok) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`);
  if (!ok) failures += 1;
};

async function newToken(profile) {
  const res = await fetch(`${base}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  return (await res.json()).token;
}

async function connect(token) {
  const client = new Client({ name: 'twiggy-smoke-test', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  return client;
}

async function call(client, name, args = {}) {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content?.[0]?.text ?? '';
  let data = r.structuredContent;
  if (!data) {
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
  }
  console.log(`\n-- ${name} ${JSON.stringify(args)}${r.isError ? '  [isError]' : ''}`);
  console.log(JSON.stringify(data).slice(0, 350));
  return { isError: Boolean(r.isError), data };
}

// 1. No token -> 401
const noAuth = await fetch(`${base}/mcp`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
});
check('/mcp without token returns 401', noAuth.status === 401);

// 2. Connect as user A (vegetarian, peanut allergy)
const tokenA = await newToken({ diet: 'veg', allergens: ['peanuts'], city: 'Hyderabad', budget: 500 });
const a = await connect(tokenA);

const listed = (await a.listTools()).tools.map((t) => t.name).sort();
console.log('\nTools:', listed.join(', '));
const expected = [
  'add_to_cart', 'cancel_order', 'get_menu', 'place_order',
  'preview_order', 'search_restaurants', 'track_order', 'view_cart',
].sort();
check('exactly the 8 required tools exist', JSON.stringify(listed) === JSON.stringify(expected));

// 3. Search, filters, safety
const s = await call(a, 'search_restaurants', { query: 'biryani', min_spice: 3, max_price: 300, max_eta_minutes: 30, limit: 3 });
const dishes = (s.data.restaurants ?? []).flatMap((r) => r.matching_dishes);
check('search returns dishes', dishes.length > 0);
check('all dishes veg, <= 300, <= 30 min, no peanut',
  dishes.every((d) => d.veg_type === 'veg' && d.price <= 300 && d.eta_minutes <= 30 && !d.allergens.includes('peanut')));
const dish = dishes[0];

const menu = await call(a, 'get_menu', { restaurant_id: s.data.restaurants[0].id });
check('menu has dishes', menu.data.dishes?.length > 0);

// 4. Cart
await call(a, 'add_to_cart', { dish_id: dish.id, quantity: 1 });
const two = await call(a, 'add_to_cart', { dish_id: dish.id, quantity: 2, mode: 'set' });
check('make it two: quantity is 2', two.data.item_count === 2);
const cart = await call(a, 'view_cart');
check('view_cart shows 2 items', cart.data.item_count === 2);

// 5. Guardrails through MCP
const bad = await call(a, 'add_to_cart', { dish_id: 'D0002', quantity: 1 }); // Chettinad Chicken
check('nonveg dish refused for veg user', bad.isError && bad.data.error === 'unsafe_dish');

// 6. Confirmation flow
const fake = await call(a, 'place_order', { confirmation_id: 'cnf_fake' });
check('place_order with fake confirmation refused', fake.isError && fake.data.error === 'invalid_confirmation');

const preview = await call(a, 'preview_order');
check('preview gives a confirmation id', String(preview.data.confirmation_id).startsWith('cnf_'));
const placed = await call(a, 'place_order', { confirmation_id: preview.data.confirmation_id });
check('place_order with real confirmation works', placed.data.status === 'PLACED');
const reuse = await call(a, 'place_order', { confirmation_id: preview.data.confirmation_id });
check('confirmation cannot be reused', reuse.isError && reuse.data.error === 'confirmation_used');

const tracked = await call(a, 'track_order', { order_id: placed.data.order_id });
check('track_order works', tracked.data.order_id === placed.data.order_id);

// 7. Another user cannot see user A's order
const tokenB = await newToken({ diet: 'nonveg', city: 'Hyderabad' });
const b = await connect(tokenB);
const spy = await call(b, 'track_order', { order_id: placed.data.order_id });
check("user B cannot track user A's order", spy.isError && spy.data.error === 'order_not_found');
const spyCancel = await call(b, 'cancel_order', { order_id: placed.data.order_id });
check("user B cannot cancel user A's order", spyCancel.isError && spyCancel.data.error === 'order_not_found');
const bCart = await call(b, 'view_cart');
check("user B's cart is empty", bCart.data.item_count === 0);

// 8. Cancel (new order so it is still cancellable)
await call(a, 'add_to_cart', { dish_id: dish.id, quantity: 1 });
const p2 = await call(a, 'preview_order');
const o2 = await call(a, 'place_order', { confirmation_id: p2.data.confirmation_id });
const cancelled = await call(a, 'cancel_order', { order_id: o2.data.order_id });
check('cancel_order works', cancelled.data.status === 'CANCELLED');

await a.close();
await b.close();
console.log(failures === 0 ? '\nALL MCP CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);