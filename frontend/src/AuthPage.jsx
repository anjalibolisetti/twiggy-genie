import { useState } from 'react';
import { api } from './api.js';
import { CITIES, DIETS, ALLERGENS } from './constants.js';

function LogoMark({ small = false }) {
  return (
    <span className={`logo-mark${small ? ' small-mark' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 48 48" role="img">
        <path d="M12 27h24c-.8 7.1-5.3 11-12 11s-11.2-3.9-12-11Z" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
        <path d="M17 24c1.2-5 3.6-7.5 7-7.5s5.8 2.5 7 7.5M18 32h12" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
        <path d="m36.5 10 .8 2.7L40 14l-2.7.8-.8 2.7-.8-2.7L33 14l2.7-1.3.8-2.7Z" fill="currentColor" />
      </svg>
    </span>
  );
}

export default function AuthPage({ onAuth }) {
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({
    name: '', email: '', password: '', city: 'Hyderabad', diet: 'veg', allergens: [], budget: '', address: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setF({ ...f, [key]: e.target.value });
  const toggle = (a) =>
    setF({ ...f, allergens: f.allergens.includes(a) ? f.allergens.filter((x) => x !== a) : [...f.allergens, a] });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body =
        mode === 'login'
          ? { email: f.email, password: f.password }
          : {
              name: f.name, email: f.email, password: f.password, city: f.city, diet: f.diet,
              allergens: f.allergens,
              ...(f.budget ? { budget: Number(f.budget) } : {}),
              ...(f.address.trim() ? { address: f.address.trim() } : {}),
            };
      onAuth(await api(mode === 'login' ? '/auth/login' : '/auth/signup', { method: 'POST', body }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-hero">
        <div className="auth-brand"><LogoMark /><span>Twiggy <b>Genie</b></span></div>
        <div className="hero-copy">
          <span className="eyebrow">YOUR PERSONAL FOOD COMPANION</span>
          <h1>Your AI food<br />ordering genie.</h1>
          <p>Big cravings, little effort. Find food that fits you, build your cart, and track every order in one chat.</p>
          <div className="feature-strip">
            <span><i className="feature-check">✓</i> Diet &amp; Allergen Safe</span>
            <span><i className="feature-check">✓</i> Live MCP Tools</span>
            <span><i className="feature-check">✓</i> Instant Tracking</span>
          </div>
        </div>
        <div className="hero-orbit orbit-one" /><div className="hero-orbit orbit-two" />
        <div className="hero-food-card"><span className="food-spark">✦</span><span>Made for your kind of hungry</span><b>Fresh picks, just for you</b></div>
      </section>

      <section className="auth-form-wrap">
        <form className="auth card" onSubmit={submit}>
          <div className="auth-form-heading">
            <div className="mobile-brand"><LogoMark small /><b>Twiggy Genie</b></div>
            <h2>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h2>
            <p className="muted">{mode === 'login' ? 'Sign in and let’s find something delicious.' : 'A few details, then dinner is in good hands.'}</p>
          </div>

          <div className="tabs">
            <button type="button" className={mode === 'login' ? 'tab on' : 'tab'} onClick={() => setMode('login')}>Log in</button>
            <button type="button" className={mode === 'signup' ? 'tab on' : 'tab'} onClick={() => setMode('signup')}>Sign up</button>
          </div>

          {mode === 'signup' && <label>Name<input value={f.name} onChange={set('name')} required placeholder="Your name" /></label>}
          <label>Email<input type="email" value={f.email} onChange={set('email')} required placeholder="you@example.com" /></label>
          <label>Password<input type="password" value={f.password} onChange={set('password')} minLength={8} required placeholder="At least 8 characters" /></label>

          {mode === 'signup' && (
            <>
              <div className="row">
                <label>City<select value={f.city} onChange={set('city')}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select></label>
                <label>Diet<select value={f.diet} onChange={set('diet')}>{DIETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
              </div>
              <fieldset>
                <legend>Any allergens to avoid?</legend>
                <div className="checks">
                  {ALLERGENS.map(([v, l]) => <label key={v} className="check"><input type="checkbox" checked={f.allergens.includes(v)} onChange={() => toggle(v)} /> {l}</label>)}
                </div>
              </fieldset>
              <div className="row">
                <label>Budget (₹)<input type="number" min="1" value={f.budget} onChange={set('budget')} placeholder="Optional" /></label>
                <label>Address<input value={f.address} onChange={set('address')} placeholder="Home, Hyderabad" /></label>
              </div>
            </>
          )}

          {error && <div className="error-box">{error}</div>}
          <button className="btn primary auth-submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'}<span aria-hidden="true">→</span></button>
          <p className="auth-footnote">Your food preferences stay yours. Genie keeps them in mind.</p>
        </form>
      </section>
    </main>
  );
}
