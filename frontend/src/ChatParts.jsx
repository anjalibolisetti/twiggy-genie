import { useState } from 'react';

function inline(text) {
  return text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g).map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**') && p.length > 4) return <strong key={i}>{p.slice(2, -2)}</strong>;
    if (p.startsWith('*') && p.endsWith('*') && p.length > 2) return <em key={i}>{p.slice(1, -1)}</em>;
    return p;
  });
}

export function RichText({ text }) {
  const blocks = [];
  let list = null;
  for (const line of text.split('\n')) {
    const m = /^\s*(?:[-*•]|\d+\.)\s+(.*)$/.exec(line);
    if (m) {
      if (!list) { list = []; blocks.push({ list }); }
      list.push(m[1]);
    } else {
      list = null;
      if (line.trim()) blocks.push({ p: line });
    }
  }
  return blocks.map((b, i) =>
    b.list ? <ul key={i}>{b.list.map((item, j) => <li key={j}>{inline(item)}</li>)}</ul> : <p key={i}>{inline(b.p)}</p>,
  );
}

export function StepList({ steps = [], pending }) {
  if (!steps.length) return null;
  const running = steps.filter((s) => s.status === 'running').length;
  return (
    <details className="steps" open={pending}>
      <summary>
        <span className="trace-spark">✳</span>
        <span>Tool activity</span>
        <span className="trace-count">{steps.length} call{steps.length === 1 ? '' : 's'}</span>
        {running > 0 && <span className="trace-running">{running} running</span>}
      </summary>
      <div className="trace-list">
        {steps.map((s) => (
          <article className={`step ${s.status}`} key={s.key}>
            <div className="step-head">
              <span className="trace-status" aria-hidden="true">{s.status === 'running' ? '◌' : s.status === 'ok' ? '✓' : '!'}</span>
              <code>{s.name || 'Unknown tool'}</code>
              <span className="trace-status-label">{s.status === 'running' ? 'Running' : s.status === 'ok' ? 'Complete' : 'Needs attention'}</span>
            </div>
            <div className="trace-detail">
              <span>Arguments</span>
              <code className="args">{JSON.stringify(s.args ?? {})}</code>
            </div>
            <div className="trace-detail">
              <span>Result</span>
              <p>{s.summary || (s.status === 'running' ? 'Waiting for tool result…' : s.status === 'error' ? 'Tool call failed' : 'Completed')}</p>
            </div>
          </article>
        ))}
      </div>
    </details>
  );
}

export function Recommendations({ steps = [], onAdd, disabled }) {
  const [addedDishId, setAddedDishId] = useState(null);
  const search = [...steps].reverse().find((s) => s.name === 'search_restaurants' && s.status === 'ok' && s.data?.restaurants?.length);
  if (!search) return null;
  return (
    <div className="recs">
      {search.data.restaurants.slice(0, 3).map((r) => (
        <article className="rec" key={r.id}>
          <div className="rec-head">
            <div className="rec-title"><span className="restaurant-mark" aria-hidden="true">✦</span><strong>{r.name}</strong></div>
            <div className="restaurant-meta">
              <span className="rating-badge">★ {Number(r.rating).toFixed(1)}</span>
              <span className="eta-badge">◷ {r.eta_minutes} min</span>
              <span className="muted small">{r.cuisine}</span>
            </div>
          </div>
          {(r.matching_dishes ?? []).map((d) => (
            <div className="dish" key={d.id}>
              <div className="dish-info">
                <div className="dish-name"><span className={`fssai-dot ${d.veg_type}`} title={d.veg_type === 'nonveg' ? 'Non-vegetarian' : 'Vegetarian'} />{d.name}</div>
                <div className="dish-meta"><strong>₹{d.price}</strong><span>Spice {d.spice_level}/5</span></div>
                {(d.allergens ?? []).length > 0 && <div className="allergen-tags">{d.allergens.map((allergen) => <span className="allergen-tag" key={allergen}>{allergen.replace('_', ' ')}</span>)}</div>}
              </div>
              <button
                className={`btn add-btn${addedDishId === d.id ? ' just-added' : ''}`}
                disabled={disabled}
                onClick={() => {
                  setAddedDishId(d.id);
                  window.setTimeout(() => setAddedDishId((current) => current === d.id ? null : current), 950);
                  onAdd(d, r);
                }}
              >{addedDishId === d.id ? '✓ Added' : '+ Add'}</button>
            </div>
          ))}
        </article>
      ))}
    </div>
  );
}
