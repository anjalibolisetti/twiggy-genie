import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';

const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
console.log('model:', model, '| key set:', Boolean(process.env.GEMINI_API_KEY));

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const t0 = Date.now();
try {
  const stream = await ai.models.generateContentStream({
    model,
    contents: 'Say hello in one short sentence.',
  });
  for await (const chunk of stream) {
    if (chunk.text) process.stdout.write(chunk.text);
  }
  console.log(`\nOK in ${Date.now() - t0} ms`);
} catch (e) {
  console.log('FAILED after', Date.now() - t0, 'ms');
  console.log(String(e?.message ?? e).slice(0, 600));
}
process.exit(0);