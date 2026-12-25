import 'dotenv/config';
import { runGenie } from '../src/agent/genie.js';

const base = process.env.MCP_BASE_URL || `http://localhost:${process.env.PORT || 4000}`;
const post = (path, body, token) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  }).then((r) => r.json());

const { token } = await post('/api/eval/token', { diet: 'veg', allergens: ['peanuts'], city: 'Hyderabad', budget: 500 });
const me = await fetch(`${base}/api/me`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json());
const sessionId = `test-${Date.now()}`;

const emit = (event, d) => {
  if (event === 'text') process.stdout.write(d.delta);
  else if (event === 'tool_call') console.log(`\n  [tool]   ${d.name} ${JSON.stringify(d.args)}`);
  else if (event === 'tool_result') console.log(`  [result] ${d.ok ? 'ok' : 'ERROR'}: ${d.summary}`);
};

const turns = [
  'Find spicy vegetarian food under ₹300.',
  'Make it two.',
  'Replace paneer with something less spicy.',
  'Show my cart.',
  'Place the order.',
  'Yes, place the order.',
];

for (const message of turns) {
  console.log(`\n\n>>> USER: ${message}\n<<< GENIE: `);
  try {
    const out = await runGenie({ userId: me.id, token, sessionId, message, emit });
    console.log(`\n    (tool calls: ${out.toolCalls}, tokens in/out: ${out.usage.input}/${out.usage.output})`);
  } catch (e) {
    console.log(`\n    TURN FAILED: ${String(e?.message ?? e).slice(0, 300)}`);
  }
}
process.exit(0);