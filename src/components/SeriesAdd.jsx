import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import NavBar from './NavBar';
import { useFlowViewport } from './AddFlow';
import { subtext } from '../utils/itemNotes';
import { lastDays, rankSupplements, rankSymptoms, matches } from '../utils/seriesRank';
import './seriesAdd.css';

// Phone Progress "Add to chart" (option C, v7.25.0): one page for supplements, symptoms and wellbeing.
// Tabs switch type; each list puts what you take (or feel) most on top and folds the rest; every row
// carries its own 30-day trend; search and Done sit at the bottom by the thumb. Desktop keeps SeriesPicker.
// Symptoms first and the default tab (v7.25.1)
const TABS = [
  { key: 'sym', label: 'Symptoms' },
  { key: 'supp', label: 'Supplements' },
  { key: 'wb', label: 'Wellbeing' },
];
const W = 64, H = 26;

// Symptoms and wellbeing: a line on the fixed 0-5 scale (3-day average, gaps bridged), so rows compare
function Line({ values, color }) {
  const pts = values.map((v, i) => {
    const win = values.slice(Math.max(0, i - 1), i + 2).filter((x) => x !== null);
    return win.length ? [i, win.reduce((a, b) => a + b, 0) / win.length] : null;
  }).filter(Boolean);
  if (pts.length < 2) return <svg className="sa-spark" viewBox={`0 0 ${W} ${H}`} aria-hidden="true"><path d={`M0 ${H - 2}H${W}`} className="none" /></svg>;
  const x = (i) => (i / (values.length - 1)) * W;
  const y = (v) => H - 2 - (Math.min(5, Math.max(0, v)) / 5) * (H - 4);
  const d = pts.map(([i, v], k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  return <svg className="sa-spark" viewBox={`0 0 ${W} ${H}`} aria-hidden="true"><path d={d} style={color ? { stroke: color } : undefined} /></svg>;
}

// Supplements: one thin bar per day taken, height = that day's dose against the row's biggest dose
function Bars({ values, color }) {
  const max = Math.max(0, ...values.filter((v) => v !== null));
  const step = W / values.length;
  return (
    <svg className="sa-spark" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {values.map((v, i) => {
        if (v === null || !max) return null;
        const h = Math.max(4, (v / max) * (H - 4));
        return <rect key={i} x={i * step + 0.3} y={H - 2 - h} width={Math.max(1, step - 0.8)} height={h} rx="0.6" style={color ? { fill: color } : undefined} />;
      })}
      <path d={`M0 ${H - 1}H${W}`} className="base" />
    </svg>
  );
}

export default function SeriesAdd({
  supplements, symptoms, entries, stackEntries, trackingMode, todayStr,
  selectedSupplements, selectedSymptoms, suppColors, symColors,
  onToggleSupplement, onToggleSymptom, onClearAll, onClose, max = 3,
}) {
  const rootRef = useRef(null);
  useFlowViewport(rootRef);
  const [tab, setTab] = useState(() => (selectedSymptoms.length >= max && selectedSupplements.length < max ? 'supp' : 'sym'));
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState({}); // folded sections opened by "Show N"

  const dates = useMemo(() => lastDays(todayStr), [todayStr]);
  const lists = useMemo(() => ({
    supp: rankSupplements(supplements, stackEntries, dates),
    sym: rankSymptoms(symptoms, entries, dates, trackingMode, false),
    wb: rankSymptoms(symptoms, entries, dates, trackingMode, true),
  }), [supplements, symptoms, entries, stackEntries, dates, trackingMode]);

  const isSupp = (k) => k === 'supp';
  const selectedOf = (k) => (isSupp(k) ? selectedSupplements : selectedSymptoms);
  const colorsOf = (k) => (isSupp(k) ? suppColors : symColors);
  const toggleOf = (k) => (isSupp(k) ? onToggleSupplement : onToggleSymptom);

  const q = search.trim();
  // While searching: every type at once, everything unfolded
  const found = q ? TABS.map((t) => ({
    ...t,
    rows: [...lists[t.key].top, ...lists[t.key].rest, ...(lists[t.key].hidden || [])].filter((r) => matches(r.item, q)),
  })).filter((t) => t.rows.length) : [];
  const allFound = found.flatMap((t) => t.rows.map((r) => ({ k: t.key, r })));
  const sole = allFound.length === 1 ? allFound[0] : null;

  const finish = () => {
    if (sole && !selectedOf(sole.k).includes(sole.r.item.id) && selectedOf(sole.k).length < max) toggleOf(sole.k)(sole.r.item.id);
    onClose();
  };

  const row = (k, r) => {
    const sel = selectedOf(k);
    const idx = sel.indexOf(r.item.id);
    const on = idx >= 0;
    const color = on ? colorsOf(k)[idx] : null;
    const full = !on && sel.length >= max;
    const sub = r.item.description ? subtext(r.item.description) : '';
    return (
      <button
        key={`${k}:${r.item.id}`}
        type="button"
        className={`u-row sa-row${on ? ' sel' : ''}${full ? ' full' : ''}`}
        style={on ? { '--c': color } : undefined}
        aria-pressed={on}
        disabled={full}
        onClick={() => {
          toggleOf(k)(r.item.id);
          // A pick from a search clears it and lands on that item's tab, ready for the next one
          if (q) { setSearch(''); setTab(k); }
        }}
      >
        <span className="u-t"><b>{r.item.name}</b>{sub && <small>{sub}</small>}</span>
        {isSupp(k) ? <Bars values={r.values} color={color} /> : <Line values={r.values} color={color} />}
        <span className={`u-check sa-check${on ? ' on' : ''}`}><svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10" /></svg></span>
      </button>
    );
  };

  const TOP = { supp: 'Taking', sym: 'Most noticeable', wb: 'Most rated' };
  const REST = { supp: 'Removed', sym: 'Barely there' };
  const list = lists[tab];
  const restOpen = open[tab] || list.rest.some((r) => selectedOf(tab).includes(r.item.id));
  const hiddenRows = isSupp(tab) ? [] : list.hidden || [];
  const hiddenOpen = open[`${tab}:hidden`] || hiddenRows.some((r) => selectedOf(tab).includes(r.item.id));
  const count = selectedOf(tab).length;
  // What's on the chart now, in chart order, each with its line colour and a ×
  const nameOf = (list, id) => list?.find((i) => i.id === id)?.name;
  const onChart = [
    ...selectedSupplements.map((id, i) => ({ id: `s:${id}`, name: nameOf(supplements, id), color: suppColors[i], remove: () => onToggleSupplement(id) })),
    ...selectedSymptoms.map((id, i) => ({ id: `y:${id}`, name: nameOf(symptoms, id), color: symColors[i], remove: () => onToggleSymptom(id) })),
  ].filter((o) => o.name);

  return createPortal(
    <div className="u-screen sa" ref={rootRef} role="dialog" aria-label="Add to chart">
      <NavBar back={onClose} backLabel="Progress" title="Add to chart">
        {!q && <span className="sa-count">{count} of {max}</span>}
      </NavBar>
      <div className="sa-scroll">
        {!q && onChart.length > 0 && (
          <div className="u-list sa-on">
            <div className="u-sec">On chart<button type="button" onClick={onClearAll}>Clear all</button></div>
            {onChart.map((o) => (
              <div key={o.id} className="u-row sa-onrow">
                <span className="sa-dot" style={{ background: o.color }} />
                <span className="u-t"><b>{o.name}</b></span>
                <button type="button" className="sa-x" aria-label={`Remove ${o.name}`} onClick={o.remove}>×</button>
              </div>
            ))}
          </div>
        )}
        <div className="u-seg sa-tabs">
          {TABS.map((t) => (
            <button key={t.key} type="button" className={!q && tab === t.key ? 'on' : ''} onClick={() => { setTab(t.key); setSearch(''); }}>{t.label}</button>
          ))}
        </div>
        {q ? (
          found.length ? found.map((t) => (
            <div key={t.key} className="u-list">
              <div className="u-sec">{t.label}</div>
              {t.rows.map((r) => row(t.key, r))}
            </div>
          )) : <div className="sa-empty">Nothing matches “{q}”.</div>
        ) : (
          <>
            {list.top.length > 0 && (
              <div className="u-list">
                <div className="u-sec">{TOP[tab]}</div>
                {list.top.map((r) => row(tab, r))}
              </div>
            )}
            {list.rest.length > 0 && (
              <div className="u-list">
                <div className="u-sec">
                  {REST[tab]}
                  {!restOpen && <button type="button" onClick={() => setOpen((o) => ({ ...o, [tab]: true }))}>Show {list.rest.length} ›</button>}
                </div>
                {restOpen && list.rest.map((r) => row(tab, r))}
              </div>
            )}
            {hiddenRows.length > 0 && (
              <div className="u-list">
                <div className="u-sec">
                  Removed
                  {!hiddenOpen && <button type="button" onClick={() => setOpen((o) => ({ ...o, [`${tab}:hidden`]: true }))}>Show {hiddenRows.length} ›</button>}
                </div>
                {hiddenOpen && hiddenRows.map((r) => row(tab, r))}
              </div>
            )}
            {!list.top.length && !list.rest.length && !hiddenRows.length && <div className="sa-empty">Nothing here yet.</div>}
          </>
        )}
      </div>
      <div className="sa-foot">
        <label className="u-input sa-search">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') { e.stopPropagation(); if (search) setSearch(''); else onClose(); }
              if (e.key === 'Enter') finish();
            }}
            enterKeyHint="done"
            placeholder="Search"
          />
          {search && <button type="button" className="sa-clear" aria-label="Clear search" onClick={() => setSearch('')}>×</button>}
        </label>
        <button type="button" className="u-btn primary sa-done" onClick={finish}>Done</button>
      </div>
    </div>,
    document.body
  );
}
