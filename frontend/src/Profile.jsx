import { useEffect, useState } from 'react';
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
  const toggle = (allergen) =>
    setF({ ...f, allergens: f.allergens.includes(allergen) ? f.allergens.filter((x) => x !== allergen) : [...f.allergens, allergen] });

  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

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
    <div className="modal-bg profile-backdrop" onClick={onClose}>
      <form className="card modal profile-dialog" role="dialog" aria-modal="true" aria-labelledby="profile-title" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <header className="profile-header">
          <div>
            <span className="profile-kicker">YOUR FOOD, YOUR WAY</span>
            <h2 id="profile-title">Your profile</h2>
            <p>Personalize your diet, allergies, and delivery defaults</p>
          </div>
          <button className="profile-close" type="button" onClick={onClose} aria-label="Close profile">×</button>
        </header>

        <div className="profile-fields">
          <label className="profile-field profile-full">Full name<input value={f.name} onChange={set('name')} required /></label>
          <label className="profile-field">City
            <select value={f.city} onChange={set('city')}>{CITIES.map((city) => <option key={city}>{city}</option>)}</select>
          </label>
          <label className="profile-field">Diet
            <select value={f.diet} onChange={set('diet')}>{DIETS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          </label>

          <fieldset className="profile-allergens profile-full">
            <legend>Allergens to avoid</legend>
            <p>Genie will keep these out of your recommendations.</p>
            <div className="allergen-pills">
              {ALLERGENS.map(([value, label]) => {
                const selected = f.allergens.includes(value);
                return <button key={value} type="button" className={`allergen-pill${selected ? ' selected' : ''}`} aria-pressed={selected} onClick={() => toggle(value)}><span className="pill-check" aria-hidden="true">{selected ? '✓' : '+'}</span>{label}</button>;
              })}
            </div>
          </fieldset>

          <label className="profile-field">Default budget
            <span className="budget-input"><span aria-hidden="true">₹</span><input type="number" min="1" value={f.budget} onChange={set('budget')} placeholder="No limit" /></span>
          </label>
          <label className="profile-field">Delivery address<input value={f.address} onChange={set('address')} placeholder="Home, Hyderabad" /></label>
        </div>

        {error && <div className="error-box profile-error">{error}</div>}
        <footer className="profile-footer">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        </footer>
      </form>
    </div>
  );
}
