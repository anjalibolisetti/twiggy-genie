const BASE = (import.meta.env.VITE_API_URL || 'http://localhost:4000').replace(/\/$/, '');

export const getToken = () => localStorage.getItem('tg_token');
export const setToken = (t) => (t ? localStorage.setItem('tg_token', t) : localStorage.removeItem('tg_token'));

function makeError(res, data) {
  const detail = Array.isArray(data.details) ? data.details.map((d) => `${d.path}: ${d.message}`).join(', ') : '';
  const err = new Error(detail || data.message || data.error || `Request failed (${res.status})`);
  err.status = res.status;
  err.code = data.error;
  return err;
}

export async function api(path, { method = 'GET', body } = {}) {
  const token = getToken();
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw makeError(res, data);
  return data;
}

// Reads the Server-Sent Events stream from POST /api/chat
export async function streamChat(message, sessionId, onEvent) {
  const res = await fetch(`${BASE}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ message, session_id: sessionId }),
  });
  if (!res.ok) throw makeError(res, await res.json().catch(() => ({})));

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let end;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      let event = 'message';
      let data = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data += line.slice(5).trim();
      }
      if (data) {
        try { onEvent(event, JSON.parse(data)); } catch { /* ignore a broken chunk */ }
      }
    }
  }
}
