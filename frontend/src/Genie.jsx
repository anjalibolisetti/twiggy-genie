import { useEffect, useRef, useState } from 'react';
import { api, streamChat } from './api.js';
import { RichText, StepList, Recommendations } from './ChatParts.jsx';
import { CartPanel, OrdersPanel } from './SidePanels.jsx';
import Profile from './Profile.jsx';
import OrderSuccessModal from './OrderSuccessModal.jsx';
import { DIET_LABEL } from './constants.js';

const SUGGESTIONS = [
  'Find spicy vegetarian food under ₹300',
  'Something light for dinner that arrives in 30 minutes',
  'Show my cart',
  'Track my order',
];
const FINISHED = ['DELIVERED', 'CANCELLED'];
const SUGGESTION_MARKS = ['⌕', '◷', '＋', '↗'];

function LogoMark({ small = false }) {
  return (
    <span className={`logo-mark${small ? ' small-mark' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 48 48">
        <path d="M12 27h24c-.8 7.1-5.3 11-12 11s-11.2-3.9-12-11Z" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
        <path d="M17 24c1.2-5 3.6-7.5 7-7.5s5.8 2.5 7 7.5M18 32h12" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
        <path d="m36.5 10 .8 2.7L40 14l-2.7.8-.8 2.7-.8-2.7L33 14l2.7-1.3.8-2.7Z" fill="currentColor" />
      </svg>
    </span>
  );
}

function newSessionId() {
  const id = crypto.randomUUID();
  localStorage.setItem('tg_session', id);
  return id;
}

export default function Genie({ user, setUser, onLogout }) {
  const [sessionId, setSessionId] = useState(() => localStorage.getItem('tg_session') || newSessionId());
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [cart, setCart] = useState(null);
  const [orders, setOrders] = useState([]);
  const [awaitingConfirm, setAwaitingConfirm] = useState(false);
  const [notice, setNotice] = useState('');
  const [showProfile, setShowProfile] = useState(false);
  const [successOrder, setSuccessOrder] = useState(null);
  const [highlightedOrderId, setHighlightedOrderId] = useState(null);
  const bottom = useRef(null);

  // Load saved conversation, cart and orders
  useEffect(() => {
    api(`/chat/history?session_id=${sessionId}`)
      .then((r) => setMessages(r.messages.map((m, i) => ({ id: `h${i}`, role: m.role, text: m.text, steps: [] }))))
      .catch(() => {});
    api('/cart').then(setCart).catch(() => {});
    api('/orders').then((r) => setOrders(r.orders)).catch(() => {});
  }, [sessionId]);

  // Live order tracking: refresh while an order is still active
  const active = orders.some((o) => !FINISHED.includes(o.status));
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => api('/orders').then((r) => setOrders(r.orders)).catch(() => {}), 8000);
    return () => clearInterval(t);
  }, [active]);

  useEffect(() => {
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    bottom.current?.scrollIntoView({ behavior });
  }, [messages]);

  const upsertOrder = (o) =>
    setOrders((prev) => [o, ...prev.filter((x) => x.order_id !== o.order_id)].sort((a, b) => b.order_id - a.order_id));

  async function send(text, { confirm = false } = {}) {
    const message = text.trim();
    if (!message || busy) return;
    setInput('');
    setBusy(true);
    setNotice('');
    if (!confirm) setAwaitingConfirm(false);

    const id = crypto.randomUUID();
    setMessages((m) => [
      ...m,
      { id: `u${id}`, role: 'user', text: message },
      { id: `a${id}`, role: 'assistant', text: '', steps: [], pending: true },
    ]);
    const patch = (fn) => setMessages((m) => m.map((x) => (x.id === `a${id}` ? fn(x) : x)));

    try {
      await streamChat(message, sessionId, (event, d) => {
        if (event === 'text') patch((x) => ({ ...x, text: x.text + d.delta }));
        else if (event === 'tool_call') {
          patch((x) => ({
            ...x,
            steps: [...x.steps, { key: d.id ?? `${x.steps.length}-${d.name}`, id: d.id, name: d.name, args: d.args ?? {}, status: 'running' }],
          }));
        } else if (event === 'tool_result') {
          patch((x) => {
            const steps = [...x.steps];
            for (let i = steps.length - 1; i >= 0; i -= 1) {
              const sameCall = d.id ? steps[i].id === d.id : steps[i].name === d.name;
              if (sameCall && steps[i].status === 'running') {
                steps[i] = { ...steps[i], status: d.ok ? 'ok' : 'error', summary: d.summary, data: d.data };
                break;
              }
            }
            return { ...x, steps };
          });
          if (d.ok && d.name === 'preview_order') setAwaitingConfirm(true);
          if (d.ok && d.name === 'place_order') {
            setAwaitingConfirm(false);
            setSuccessOrder(d.data);
          }
          if (d.ok && d.name === 'add_to_cart') setAwaitingConfirm(false);
        } else if (event === 'cart') setCart(d);
        else if (event === 'order') upsertOrder(d);
        else if (event === 'error') patch((x) => ({ ...x, text: `${x.text}${x.text ? '\n\n' : ''}⚠️ ${d.message}` }));
      });
    } catch (err) {
      if (err.status === 401) { onLogout(); return; }
      patch((x) => ({ ...x, text: x.text || `⚠️ ${err.message}` }));
    } finally {
      patch((x) => ({ ...x, pending: false }));
      setBusy(false);
    }
  }

  async function changeQty(dishId, quantity) {
    try {
      setCart(await api(`/cart/items/${dishId}`, { method: 'PUT', body: { quantity } }));
      setAwaitingConfirm(false);
    } catch (e) { setNotice(e.message); }
  }
  async function clearCart() {
    try { setCart(await api('/cart', { method: 'DELETE' })); setAwaitingConfirm(false); } catch (e) { setNotice(e.message); }
  }
  async function cancelOrder(orderId) {
    try { upsertOrder(await api(`/orders/${orderId}/cancel`, { method: 'POST' })); } catch (e) { setNotice(e.message); }
  }
  function newChat() {
    setSessionId(newSessionId());
    setMessages([]);
    setAwaitingConfirm(false);
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><LogoMark small /><span>Twiggy <b>Genie</b></span></div>
        <div className="who">
          <span>{user.name}</span>
          <span className="badge">{DIET_LABEL[user.diet]}</span>
          {user.allergens.map((a) => <span className="badge warn" key={a}>no {a.replace('_', ' ')}</span>)}
          <span className="muted">· {user.city}</span>
        </div>
        <div className="actions">
          <button className="btn ghost" onClick={newChat}>New chat</button>
          <button className="btn ghost" onClick={() => setShowProfile(true)}>Profile</button>
          <button className="btn ghost" onClick={onLogout}>Log out</button>
        </div>
      </header>

      <main>
        <section className="chat">
          <div className="messages">
            {messages.length === 0 && (
              <div className="empty">
                <div className="empty-logo"><LogoMark /></div>
                <span className="eyebrow">A LITTLE MAGIC, A LOT OF FLAVOR</span>
                <h2>What are you craving, {user.name.split(' ')[0]}?</h2>
                <p className="muted">Tell me what sounds good. I’ll find a safe, tasty match around you.</p>
                <div className="chips">
                  {SUGGESTIONS.map((s, i) => <button key={s} className="chip" onClick={() => send(s)}><span className="chip-icon" aria-hidden="true">{SUGGESTION_MARKS[i]}</span><span>{s}</span><span className="chip-arrow" aria-hidden="true">↗</span></button>)}
                </div>
              </div>
            )}
            {messages.map((m) =>
              m.role === 'user' ? (
                <div className="msg user" key={m.id}><div className="bubble">{m.text}</div></div>
              ) : (
                <div className="msg bot" key={m.id}>
                  <div className="avatar"><LogoMark small /></div>
                  <div className="content">
                    <StepList steps={m.steps} pending={m.pending} />
                    {m.text ? (
                      <div className="bubble"><RichText text={m.text} /></div>
                    ) : (
                      m.pending && <div className="bubble typing">Genie is thinking…</div>
                    )}
                    <Recommendations
                      steps={m.steps}
                      disabled={busy}
                      onAdd={(d, r) => send(`Add ${d.name} (${d.id}) from ${r.name} to my cart`)}
                    />
                  </div>
                </div>
              ),
            )}
            <div ref={bottom} />
          </div>

          {awaitingConfirm && !busy && (
            <div className="confirm-bar">
              <span>Ready to place this order?</span>
              <button className="btn primary" onClick={() => send('Yes, place the order.', { confirm: true })}>Yes, place order</button>
              <button className="btn ghost" onClick={() => send('No, do not place it yet.')}>Not yet</button>
            </div>
          )}

          <form className="composer" onSubmit={(e) => { e.preventDefault(); send(input); }}>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Genie… e.g. spicy veg biryani under ₹300"
              disabled={busy}
            />
            <button className="btn primary" disabled={busy || !input.trim()}>Send</button>
          </form>
        </section>

        <aside className="side">
          {notice && <div className="error-box" onClick={() => setNotice('')}>{notice}</div>}
          <CartPanel cart={cart} onQty={changeQty} onClear={clearCart} />
          <OrdersPanel orders={orders} onCancel={cancelOrder} highlightedOrderId={highlightedOrderId} />
        </aside>
      </main>

      {showProfile && <Profile user={user} onSaved={setUser} onClose={() => setShowProfile(false)} />}
      {successOrder && <OrderSuccessModal order={successOrder} onClose={() => setSuccessOrder(null)} onTrack={(orderId) => { setHighlightedOrderId(orderId); setSuccessOrder(null); }} />}
    </div>
  );
}
