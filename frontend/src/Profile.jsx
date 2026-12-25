import { useState } from 'react';
import { api } from './api.js';
import { CITIES, DIETS, ALLERGENS } from './constants.js';

export default function Profile({ user, onSaved, onClose }) {
  const [f, setF] = useState({
    name: user.name, city: user.city, diet: user.diet, allergens: user.allergens,
    budget: user.default_budget ?? '', address: user.address_line ?? '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setF({ ...f, [key]: e.target.value });
  const toggle = (a) =>
    setF({ ...f, allergens: f.allergens.includes(a) ? f.allergens.filter((x) => x !== a) : [...f.allergens, a] });

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      let address = f.address.trim();
      if (f.city !== user.city && address === (user.address_line ?? '')) address = `Home, ${f.city}`;
      const updated = await api('/me', {
        method: 'PUT',
        body: {
          name: f.name, city: f.city, diet: f.diet, allergens: f.allergens,
          budget: f.budget === '' ? null : Number(f.budget),
          address: address || undefined,
        },
      });
      onSaved(updated);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="card modal" role="dialog" aria-modal="true" aria-labelledby="profile-title" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h3 id="profile-title">Your profile</h3>
        <label>Name<input value={f.name} onChange={set('name')} required /></label>
        <div className="row">
          <label>City
            <select value={f.city} onChange={set('city')}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select>
          </label>
          <label>Diet
            <select value={f.diet} onChange={set('diet')}>{DIETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </label>
        </div>
        <fieldset>
          <legend>Allergens</legend>
          <div className="checks">
            {ALLERGENS.map(([v, l]) => (
              <label key={v} className="check">
                <input type="checkbox" checked={f.allergens.includes(v)} onChange={() => toggle(v)} /> {l}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="row">
          <label>Default budget (₹)<input type="number" min="1" value={f.budget} onChange={set('budget')} /></label>
          <label>Address<input value={f.address} onChange={set('address')} /></label>
        </div>
        {error && <div className="error-box">{error}</div>}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </div>
  );
}
