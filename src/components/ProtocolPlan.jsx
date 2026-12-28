import { useEffect, useMemo, useRef, useState } from 'react';
import './protocolPlan.css';
import NavBar from './NavBar';
import {
  KINDS, kindOf, SOURCE_LABELS, phaseOf, timelineRange, barFor, addDaysKey, daysBetween, doseText,
  dragDates, planSections, shiftEnd,
} from '../protocolPlan/plan';

// Protocol plan: what Nicole has recommended (written by the Glimpse Health MCP) and what Nate plans
// himself, on a timeline. Desktop shows the calendar with a detail panel; the phone shows the list.

const fmt = (key, opts = { month: 'short', day: 'numeric' }) =>
  key ? new Date(`${key}T12:00:00`).toLocaleDateString('en-US', opts) : '';
const spanText = (item) => {
  if (!item.startDate) return 'Start date not set';
  const start = `${fmt(item.startDate, { weekday: 'short', month: 'short', day: 'numeric' })}`;
  const end = item.endedOn || item.endDate;
  if (!end) return item.kind === 'test' ? start : `From ${start}`;
  const days = daysBetween(item.startDate, end) + 1;
  const len = days % 7 === 0 ? `${days / 7} week${days === 7 ? '' : 's'}` : `${days} days`;
  return `${start} → ${fmt(end)} · ${len}`;
};

export function PlanDetail({ item, todayKey, onEnd, onEdit, onRemove, onAddToList, onClose }) {
  const [ending, setEnding] = useState(false);
  const [endReason, setEndReason] = useState('');
  const [outcome, setOutcome] = useState('');
  const phase = phaseOf(item, todayKey);
  const k = kindOf(item.kind);
  const src = item.source || {};
  return (
    <div className="pp-detail">
      <div className="pp-detail-head">
        <span className="pp-kind" style={{ '--c': k.color }}>{k.label}</span>
        <span className={`pp-phase ${phase}`}>{phase === 'active' ? 'Active' : phase === 'upcoming' ? 'Upcoming' : 'Ended'}</span>
        {onClose && <button className="pp-x" aria-label="Close details" onClick={onClose}>×</button>}
      </div>
      <h3>{item.name}</h3>
      {doseText(item) && <p className="pp-dose">{doseText(item)}</p>}
      <p className="pp-when">{spanText(item)}</p>
      {item.since && <p className="pp-muted">You've been taking it since {fmt(item.since, { month: 'short', day: 'numeric', year: 'numeric' })}; the plan continues it from here.</p>}
      {item.planned && (item.planned.startDate !== undefined || item.planned.endDate !== undefined) && (
        <p className="pp-muted">You changed the dates. The plan said {item.planned.startDate !== undefined ? `start ${fmt(item.planned.startDate) || 'unset'}` : ''}{item.planned.startDate !== undefined && item.planned.endDate !== undefined ? ', ' : ''}{item.planned.endDate !== undefined ? `end ${fmt(item.planned.endDate) || 'open'}` : ''}.</p>
      )}
      {item.condition && <p className="pp-cond">{item.condition}</p>}
      {item.reason && <><h4>Why</h4><p>{item.reason}</p></>}
      {item.watchFor && <><h4>Watch for</h4><p>{item.watchFor}</p></>}
      {(item.endReason || item.outcome) && (
        <>
          <h4>How it ended</h4>
          {item.endReason && <p>{item.endReason}</p>}
          {item.outcome && <p className="pp-muted">Outcome: {item.outcome}</p>}
        </>
      )}
      <p className="pp-src">
        {SOURCE_LABELS[src.type] || 'Source'}{src.date ? ` · ${fmt(src.date, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}
        {src.link && <> · <a href={src.link} target="_blank" rel="noreferrer">open</a></>}
        {item.author && item.author !== 'nate' && <span className="pp-muted"> · added by Claude</span>}
        {item.fromList && <span className="pp-muted"> · from your supplement list</span>}
      </p>
      {item.linked && <p className="pp-muted">On your {item.linked.kind === 'factor' ? 'habits' : 'supplement'} list</p>}
      {ending ? (
        <div className="pp-form">
          <label>Why stop<input value={endReason} onChange={(e) => setEndReason(e.target.value)} placeholder="Trial finished, side effects…" /></label>
          <label>What you noticed<input value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="Less bloating, no change…" /></label>
          <div className="pp-actions">
            <button className="dn-btn primary" onClick={() => { onEnd(item, { endedOn: todayKey, endReason: endReason.trim(), outcome: outcome.trim() }); setEnding(false); }}>End today</button>
            <button className="dn-btn ghost" onClick={() => setEnding(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="pp-actions">
          {phase === 'active' && !item.linked && item.kind !== 'test' && onAddToList && <button className="dn-btn primary" onClick={() => onAddToList(item)}>Add to my list</button>}
          {phase !== 'ended' && <button className="dn-btn" onClick={() => setEnding(true)}>End</button>}
          {onEdit && <button className="dn-btn ghost" onClick={() => onEdit(item)}>Edit</button>}
          {onRemove && <button className="dn-btn ghost pp-danger" onClick={() => onRemove(item)}>Remove from plan</button>}
        </div>
      )}
    </div>
  );
}

function PlanForm({ initial, todayKey, onSave, onCancel }) {
  const [f, setF] = useState(() => ({
    name: '', kind: 'supplement', dose: '', unit: 'mg', frequency: '', startDate: todayKey, endDate: '',
    reason: '', watchFor: '', condition: '', ...initial,
  }));
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  // Moving the start moves the end with it (same length); the end can still be changed after
  const setStart = (e) => { const v = e.target.value; setF((p) => ({ ...p, startDate: v, endDate: v ? shiftEnd(p.endDate, p.startDate, v) : p.endDate })); };
  // A plan item may have no start yet (Claude's "planned" items often don't): saving must not need one.
  const problem = !f.name.trim() ? 'Give it a name to save.'
    : f.startDate && f.endDate && f.endDate < f.startDate ? 'The end date is before the start date.' : null;
  const [tried, setTried] = useState(false);
  const save = () => {
    if (problem) { setTried(true); return; }
    const doseIn = String(f.dose ?? '').trim();
    const num = Number(doseIn);
    const dose = initial && doseIn === String(initial.dose ?? '') ? (initial.dose ?? null)
      : doseIn === '' ? null : Number.isFinite(num) ? num : doseIn;
    onSave({
      ...(initial?.itemId ? { itemId: initial.itemId } : {}),
      name: f.name.trim(), kind: f.kind, dose, unit: f.unit.trim() || null,
      frequency: f.frequency.trim() || null, startDate: f.startDate || null, endDate: f.endDate || null,
      reason: f.reason.trim() || null, watchFor: f.watchFor.trim() || null, condition: f.condition.trim() || null,
    });
  };
  return (
    <div className="pp-detail pp-form">
      <div className="pp-detail-head"><b>{initial?.itemId ? (initial.author && initial.author !== 'nate' ? 'Adjust plan item' : 'Edit plan item') : 'Add to the plan'}</b><button className="pp-x" aria-label="Cancel" onClick={onCancel}>×</button></div>
      <label>Name<input autoFocus value={f.name} onChange={set('name')} placeholder="Zinc carnosine" /></label>
      <div className="pp-seg">{KINDS.map((k) => <button key={k.id} type="button" className={f.kind === k.id ? 'on' : ''} onClick={() => setF((p) => ({ ...p, kind: k.id }))}>{k.label}</button>)}</div>
      <div className="pp-row">
        <label>Dose<input inputMode="decimal" value={f.dose ?? ''} onChange={set('dose')} /></label>
        <label>Unit<input value={f.unit ?? ''} onChange={set('unit')} /></label>
        <label className="grow">How often<input value={f.frequency ?? ''} onChange={set('frequency')} placeholder="twice daily with food" /></label>
      </div>
      <div className="pp-row">
        <label>Start<input type="date" value={f.startDate || ''} onChange={setStart} /></label>
        <label>End (optional)<input type="date" value={f.endDate || ''} onChange={set('endDate')} /></label>
      </div>
      {initial?.author && initial.author !== 'nate' && <p className="pp-muted">Your changes are kept even if Claude later revises this item.</p>}
      <label>Why<textarea rows={2} value={f.reason ?? ''} onChange={set('reason')} /></label>
      <label>Watch for<textarea rows={2} value={f.watchFor ?? ''} onChange={set('watchFor')} /></label>
      <label>Condition<input value={f.condition ?? ''} onChange={set('condition')} placeholder="only if tolerated" /></label>
      {tried && problem && <p className="pp-err" role="alert">{problem}</p>}
      <div className="pp-actions">
        <button className="dn-btn primary" onClick={save}>Save</button>
        <button className="dn-btn ghost" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

// Desktop timeline. Drag a bar to move it, or its edges to change the start or end (one-day steps);
// a plain click selects. Ended items stay put.
function Timeline({ items, todayKey, selectedId, onSelect, onMove, onMenu }) {
  const [drag, setDrag] = useState(null); // {itemId, mode, x0, dayW, delta, fallbackEnd}
  const moved = useRef(false);
  const shown = useMemo(() => (drag
    ? items.map((i) => (i.itemId === drag.itemId ? { ...i, ...(dragDates(i, drag.mode, drag.delta, todayKey, drag.fallbackEnd) || {}) } : i))
    : items), [items, drag, todayKey]);
  const range = useMemo(() => timelineRange(items, todayKey), [items, todayKey]);
  // Rows keep their place while dragging (grouped by where they were before the drag)
  const base = useMemo(() => planSections(items, todayKey), [items, todayKey]);
  const byId = useMemo(() => new Map(shown.map((i) => [i.itemId, i])), [shown]);
  const rows = base.flatMap(([title, list]) => list.filter((i) => barFor(i, range) || phaseOf(i, todayKey) !== 'ended').map((i) => [title, byId.get(i.itemId)]));
  const ticks = [];
  for (let d = 0; d < range.days; d++) {
    const key = addDaysKey(range.from, d);
    if (new Date(`${key}T12:00:00`).getDay() === 1) ticks.push({ key, left: d / range.days });
  }
  const todayLeft = (daysBetween(range.from, todayKey) + 0.5) / range.days;

  const startDrag = (e, item, mode) => {
    if (!onMove || e.button !== 0) return;
    e.stopPropagation();
    const track = e.currentTarget.closest('.pp-tl-track');
    const rect = track.getBoundingClientRect();
    const dayW = rect.width / range.days;
    const dayAt = Math.floor((e.clientX - rect.left) / dayW);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    moved.current = false;
    setDrag({ itemId: item.itemId, mode, x0: e.clientX, dayW, delta: 0, fallbackEnd: addDaysKey(range.from, Math.min(dayAt, range.days - 1)) });
  };
  const onPointerMove = (e) => {
    if (!drag) return;
    const delta = Math.round((e.clientX - drag.x0) / drag.dayW);
    if (delta !== drag.delta) { moved.current = moved.current || delta !== 0; setDrag({ ...drag, delta }); }
  };
  const endDrag = () => {
    if (!drag) return;
    const item = items.find((i) => i.itemId === drag.itemId);
    const dates = item && dragDates(item, drag.mode, drag.delta, todayKey, drag.fallbackEnd);
    setDrag(null);
    if (dates && moved.current) onMove(item, dates);
  };

  let lastGroup = null;
  return (
    <div className={`pp-tl ${drag ? 'dragging' : ''}`} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={() => setDrag(null)}>
      <div className="pp-tl-head">
        <div className="pp-tl-name" />
        <div className="pp-tl-track">
          {ticks.map((t) => <span key={t.key} className="pp-tick" style={{ left: `${t.left * 100}%` }}>{fmt(t.key)}</span>)}
        </div>
      </div>
      {rows.length === 0 && <div className="pp-empty">Nothing planned yet. Items Claude adds from your calls with Nicole show up here, or plan one yourself.</div>}
      {rows.map(([group, item]) => {
        const bar = barFor(item, range);
        const k = kindOf(item.kind);
        const head = group !== lastGroup ? (lastGroup = group) : null;
        const phase = phaseOf(item, todayKey);
        const canDrag = onMove && phase !== 'ended';
        const isDragging = drag?.itemId === item.itemId;
        return (
          <div key={item.itemId}>
            {head && <div className="pp-tl-group">{head}</div>}
            <div
              role="button" tabIndex={0}
              className={`pp-tl-row ${selectedId === item.itemId ? 'on' : ''}`}
              onClick={() => { if (moved.current) { moved.current = false; return; } onSelect(item.itemId); }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(item.itemId); } }}
              onContextMenu={onMenu ? (e) => { e.preventDefault(); onMenu(item, e.clientX, e.clientY); } : undefined}
            >
              <div className="pp-tl-name">
                <b>{item.name}</b><small>{doseText(item) || k.label}</small>
                {onMenu && (
                  <button type="button" className="pp-more" aria-label={`Options for ${item.name}`}
                    onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); onMenu(item, r.left, r.bottom + 4); }}>⋯</button>
                )}
              </div>
              <div className="pp-tl-track">
                {ticks.map((t) => <i key={t.key} className="pp-grid" style={{ left: `${t.left * 100}%` }} />)}
                <i className="pp-today" style={{ left: `${todayLeft * 100}%` }} />
                {item.since && (() => {
                  const pre = barFor({ startDate: item.since, endDate: addDaysKey(item.startDate, -1) }, range);
                  return pre && <span className="pp-pre" style={{ left: `${pre.left * 100}%`, width: `${pre.width * 100}%`, '--c': k.color }} title={`Taking since ${fmt(item.since)}`} />;
                })()}
                {bar && (
                  <span
                    className={`pp-bar ${phase} ${bar.open ? 'open' : ''} ${canDrag ? 'draggable' : ''} ${isDragging ? 'drag' : ''}`}
                    style={{ left: `${bar.left * 100}%`, width: `${bar.width * 100}%`, '--c': k.color }}
                    onPointerDown={canDrag ? (e) => startDrag(e, item, 'move') : undefined}
                    title={canDrag ? 'Drag to move · drag an edge to change start or end' : undefined}
                  >
                    {canDrag && !bar.clippedLeft && <i className="pp-h l" onPointerDown={(e) => startDrag(e, item, 'start')} />}
                    <span className="pp-bar-label">
                      {isDragging
                        ? `${fmt(item.startDate)}${item.endDate ? ` → ${fmt(item.endDate)}` : ''}`
                        : item.startDate && item.startDate >= range.from && fmt(item.startDate)}
                    </span>
                    {canDrag && <i className="pp-h r" onPointerDown={(e) => startDrag(e, item, 'end')} />}
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Right-click (or ⋯) menu on a timeline row
function RowMenu({ menu, todayKey, onEdit, onEnd, onRemove, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => { if (!ref.current?.contains(e.target)) onClose(); };
    const key = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', key);
    window.addEventListener('scroll', onClose, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', key);
      window.removeEventListener('scroll', onClose, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);
  const { item, x, y } = menu;
  const ended = phaseOf(item, todayKey) === 'ended';
  const left = Math.min(x, window.innerWidth - 200);
  const top = Math.min(y, window.innerHeight - 150);
  const run = (fn) => () => { onClose(); fn(item); };
  return (
    <div ref={ref} className="pp-menu" role="menu" style={{ left, top }}>
      <div className="pp-menu-title">{item.name}</div>
      <button role="menuitem" onClick={run(onEdit)}>Open</button>
      {!ended && <button role="menuitem" onClick={run(onEnd)}>End today</button>}
      <button role="menuitem" className="pp-danger" onClick={run(onRemove)}>Remove</button>
    </div>
  );
}

function PlanList({ items, todayKey, selectedId, onSelect, renderDetail }) {
  const groups = useMemo(() => planSections(items, todayKey), [items, todayKey]);
  const section = (title, list) => list.length > 0 && (
    <div className="pp-list-sec" key={title}>
      <div className="pp-tl-group">{title}</div>
      {list.map((item) => (
        <div key={item.itemId}>
          <button className={`pp-list-row ${selectedId === item.itemId ? 'on' : ''}`} onClick={() => onSelect(selectedId === item.itemId ? null : item.itemId)}>
            <i style={{ background: kindOf(item.kind).color }} />
            <span><b>{item.name}</b><small>{spanText(item)}</small></span>
          </button>
          {selectedId === item.itemId && renderDetail(item)}
        </div>
      ))}
    </div>
  );
  return (
    <div className="pp-list">
      {items.length === 0 && <div className="pp-empty">Nothing planned yet. Items Claude adds from your calls with Nicole show up here, or plan one yourself.</div>}
      {groups.map(([title, list]) => section(title, title === 'Ended' ? list.slice(0, 20) : list))}
    </div>
  );
}

// items: the whole protocol as the Timeline shows it (planItemsView). On desktop this is the
// Timeline view of the Protocol tab: selection, the side panel and end/remove belong to the tab, so
// the same panel serves the Today checklist. The phone page keeps its own list, detail and form.
export default function ProtocolPlan({
  plan, items, todayKey, isDesktop, onAddToList, onClose, backLabel = 'Home',
  selectedId: selectedProp, onSelect, panel, onEditPlan, onEndPlan, onRemovePlan, onCreate,
  startNew = false,   // phone: open straight on the new-change form (Home's Manage > Protocol plan +)
}) {
  const [ownSelected, setOwnSelected] = useState(null);
  const selectedId = isDesktop ? selectedProp : ownSelected;
  const setSelectedId = isDesktop ? (id) => onSelect(id ? { planId: id } : null) : setOwnSelected;
  const [form, setForm] = useState(startNew ? {} : null); // null | {} (new) | item (edit, phone only)
  const selected = items.find((i) => i.itemId === selectedId);
  const [menu, setMenu] = useState(null); // {item, x, y}
  const [removed, setRemoved] = useState(null); // last removed item, for Undo (phone)
  const undoTimer = useRef(null);
  // Remove and end go through App when it passes them (phone too), so the list follows the plan
  const remove = (item) => {
    if (onRemovePlan) { onRemovePlan(item); if (selectedId === item.itemId) setSelectedId(null); setForm(null); return; }
    plan.removeItem(item);
    if (selectedId === item.itemId) setSelectedId(null);
    setForm(null);
    setRemoved(item);
    clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setRemoved(null), 8000);
  };
  const undo = () => { plan.restoreItem(removed.itemId); setRemoved(null); clearTimeout(undoTimer.current); };

  const detail = (item, closable) => (
    <PlanDetail
      item={item}
      todayKey={todayKey}
      onEnd={(i, data) => (onEndPlan ? onEndPlan(i, data) : i.fromList ? plan.editItem(i, { status: 'ended', ...data }) : plan.endItem(i.itemId, data))}
      onEdit={(i) => setForm(i)}
      onRemove={remove}
      onAddToList={onAddToList}
      onClose={closable ? () => setSelectedId(null) : null}
    />
  );
  const formEl = form && (
    <PlanForm
      initial={form.itemId ? form : null}
      todayKey={todayKey}
      onCancel={() => setForm(null)}
      onSave={(data) => {
        if (form.itemId) { (onEditPlan || plan.editItem)(form, data); setForm(null); setSelectedId(form.itemId); return; }
        const id = onCreate ? onCreate(data) : plan.saveOwnItem(data);
        setForm(null); setSelectedId(id);
      }}
    />
  );

  const undoBar = removed && (
    <div className="pp-undo" role="status">
      <span>Removed {removed.name} from your plan{removed.linked ? '. It stays on your list.' : '.'}</span>
      <button onClick={undo}>Undo</button>
    </div>
  );

  if (isDesktop) {
    return (
      <div className="pp desktop">
        <div className="pp-body">
          <div>
            <Timeline items={items} todayKey={todayKey} selectedId={selectedId} onSelect={(id) => { setSelectedId(selectedId === id ? null : id); setForm(null); }} onMove={onEditPlan} onMenu={(item, x, y) => setMenu({ item, x, y })} />
            <div className="pp-foot">
              <button className="pp-addrow" onClick={() => { setForm({}); setSelectedId(null); }}>+ Add to the plan</button>
              {plan.error && <span className="pp-err">{plan.error}</span>}
              <span className="pp-muted">Drag a bar to move it, or an edge to change its start or end.</span>
            </div>
          </div>
          {(formEl || panel) && <aside className="pp-side">{formEl || panel}</aside>}
        </div>
        {menu && (
          <RowMenu menu={menu} todayKey={todayKey} onClose={() => setMenu(null)}
            onEdit={(i) => { setForm(null); setSelectedId(i.itemId); }} onEnd={onEndPlan} onRemove={onRemovePlan} />
        )}
      </div>
    );
  }
  return (
    <div className="pp mobile">
      <NavBar back={onClose} backLabel={backLabel} title="Protocol plan" />
      {plan.error && <div className="pp-err pp-err-bar">{plan.error}</div>}
      <div className="pp-scroll">
        {formEl}
        {undoBar}
        <PlanList items={items} todayKey={todayKey} selectedId={selectedId} onSelect={setSelectedId} renderDetail={(i) => detail(i, false)} />
      </div>
      {/* Adding is the same + as every phone list: bottom right, by the thumb */}
      {!form && (
        <button type="button" className="u-fab pp-fab" aria-label="Plan an item" onClick={() => { setForm({}); setSelectedId(null); }}>
          <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
        </button>
      )}
    </div>
  );
}
