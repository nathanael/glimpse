import { useMemo, useState } from 'react';
import NavBar from './NavBar';
import {
  KINDS, kindOf, SOURCE_LABELS, phaseOf, doseText, shiftEnd, formToPlan, planProgress, phoneGroups,
} from '../protocolPlan/plan';
import { doseOn, nextStepText } from '../protocolPlan/doseSteps';

// Phone Protocol plan (option B, 2026-12-28): Now / Next / Ended rows with a progress bar, a short
// card on tap (dose, schedule, dates, one line of watch for; the rest behind More), and one Edit page
// of grouped fields with a wide Save at the bottom. Shared phone kit only (ui.css); layout in
// protocolPlan.css under .ppm.

const fmt = (key, opts = { month: 'short', day: 'numeric' }) =>
  key ? new Date(`${key}T12:00:00`).toLocaleDateString('en-US', opts) : '';
const dayFmt = { weekday: 'short', month: 'short', day: 'numeric' };

function Bar({ frac, color }) {
  return <div className="ppm-bar" style={{ '--c': color }}><i style={{ width: `${Math.round((frac ?? 0) * 100)}%` }} /></div>;
}

function Row({ item, todayKey, onOpen }) {
  const p = planProgress(item, todayKey);
  const color = kindOf(item.kind).color;
  return (
    <button type="button" className={`u-row ppm-row${p.phase === 'active' ? '' : ' quiet'}`} onClick={() => onOpen(item.itemId)}>
      <span className="u-t">
        <b>{item.name}</b>
        {p.frac !== null ? <Bar frac={p.frac} color={color} /> : <small>{p.label}</small>}
        {p.phase !== 'ended' && nextStepText(item, todayKey) && <small className="ppm-next">{nextStepText(item, todayKey)}</small>}
      </span>
      {p.frac !== null && <span className="u-val ppm-left">{p.label}</span>}
    </button>
  );
}

// Tap on a row: the key facts, End now and Edit. Why, the full watch for, condition, source and how it
// ended sit behind More.
function Card({ item, todayKey, onClose, onEdit, onEnd, onAddToList }) {
  const [more, setMore] = useState(false);
  const [ending, setEnding] = useState(false);
  const [endReason, setEndReason] = useState('');
  const [outcome, setOutcome] = useState('');
  const p = planProgress(item, todayKey);
  const phase = phaseOf(item, todayKey);
  const color = kindOf(item.kind).color;
  const src = item.source || {};
  const end = item.endedOn || item.endDate;
  const hasMore = item.reason || item.condition || item.endReason || item.outcome || (item.watchFor && item.watchFor.length > 90) || src.type || src.link;
  const lead = item.watchFor ? ['Watch for', item.watchFor] : item.condition ? ['Only if', item.condition] : item.reason ? ['Why', item.reason] : null;
  return (
    <div className="ppm-layer">
      <button type="button" className="u-scrim" aria-label="Close" onClick={onClose} />
      <div className="u-sheet ppm-card" role="dialog" aria-label={item.name}>
        <h2>{item.name}</h2>
        {(() => {
          // Today's dose, then the next planned change
          const t = doseText({ ...item, dose: doseOn(item, todayKey).dose });
          const next = phaseOf(item, todayKey) !== 'ended' && nextStepText(item, todayKey);
          return (t || next) && <p className="ppm-sub">{[t, next].filter(Boolean).join(' · ')}</p>;
        })()}
        {ending ? (
          <>
            <label className="u-label">Why stop</label>
            <input className="u-input" value={endReason} onChange={(e) => setEndReason(e.target.value)} placeholder="Trial finished, side effects…" />
            <label className="u-label">What you noticed</label>
            <input className="u-input" value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="Less bloating, no change…" />
            <div className="ppm-pair">
              <button type="button" className="u-btn" onClick={() => setEnding(false)}>Cancel</button>
              <button type="button" className="u-btn primary" onClick={() => { onEnd(item, { endedOn: todayKey, endReason: endReason.trim(), outcome: outcome.trim() }); onClose(); }}>End today</button>
            </div>
          </>
        ) : (
          <>
            {item.startDate && end ? (
              <>
                {phase === 'active' && <Bar frac={p.frac} color={color} />}
                <div className={`ppm-dates${phase === 'active' ? '' : ' top'}`}><span>{fmt(item.startDate)}</span>{phase === 'active' && <span>{p.label}</span>}<span>{phase === 'ended' && item.endedOn ? `Ended ${fmt(end)}` : fmt(end)}</span></div>
              </>
            ) : (
              <p className="ppm-when">{item.startDate ? `${phase === 'upcoming' ? 'Starts' : 'Since'} ${fmt(item.startDate, dayFmt)}${end ? '' : ' · no end date'}` : p.label}</p>
            )}
            {(lead || more) && (
              <div className="ppm-note">
                {!more && lead && <><small>{lead[0]}</small><p className="clamp">{lead[1]}</p></>}
                {more && (
                  <>
                    {item.condition && <><small>Only if</small><p>{item.condition}</p></>}
                    {item.reason && <><small>Why</small><p>{item.reason}</p></>}
                    {item.watchFor && <><small>Watch for</small><p>{item.watchFor}</p></>}
                    {item.endReason && <><small>How it ended</small><p>{item.endReason}</p></>}
                    {item.outcome && <><small>Outcome</small><p>{item.outcome}</p></>}
                    <p className="ppm-src">
                      {SOURCE_LABELS[src.type] || 'Source'}{src.date ? ` · ${fmt(src.date, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}
                      {src.link && <> · <a href={src.link} target="_blank" rel="noreferrer">Open</a></>}
                    </p>
                  </>
                )}
                {hasMore && <button type="button" className="ppm-more" onClick={() => setMore(!more)}>{more ? 'Less' : 'More'}</button>}
              </div>
            )}
            {!lead && !more && hasMore && <button type="button" className="ppm-more solo" onClick={() => setMore(true)}>More</button>}
            {phase === 'active' && !item.linked && item.kind !== 'test' && onAddToList && (
              <button type="button" className="u-btn wide ppm-add" onClick={() => { onAddToList(item); onClose(); }}>Add to my list</button>
            )}
            <div className="ppm-pair">
              {phase !== 'ended' && <button type="button" className="u-btn" onClick={() => setEnding(true)}>{phase === 'upcoming' ? 'Cancel it' : 'End now'}</button>}
              <button type="button" className={`u-btn primary${phase === 'ended' ? ' span2' : ''}`} onClick={() => onEdit(item)}>Edit</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// Notes sheet on the Edit page: why, watch for, only if
function NotesSheet({ f, set, onClose }) {
  return (
    <div className="ppm-layer">
      <button type="button" className="u-scrim" aria-label="Close" onClick={onClose} />
      <div className="u-sheet" role="dialog" aria-label="Notes">
        <h2>Notes</h2>
        <label className="u-label">Why</label>
        <textarea className="u-input" rows={3} value={f.reason ?? ''} onChange={set('reason')} />
        <label className="u-label">Watch for</label>
        <textarea className="u-input" rows={3} value={f.watchFor ?? ''} onChange={set('watchFor')} />
        <label className="u-label">Only if</label>
        <input className="u-input" value={f.condition ?? ''} onChange={set('condition')} placeholder="if tolerated" />
        <button type="button" className="u-btn primary wide big ppm-save" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

// One page for adding and editing: grouped fields, wide Save at the bottom
function EditPage({ initial, todayKey, onSave, onCancel, onRemove }) {
  const [f, setF] = useState(() => ({
    name: '', kind: 'supplement', dose: '', unit: 'mg', frequency: '', startDate: todayKey, endDate: '',
    reason: '', watchFor: '', condition: '', ...initial,
  }));
  const [notes, setNotes] = useState(false);
  const [tried, setTried] = useState(false);
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  // Moving the start moves the end with it (same length); the end can still be changed after
  const setStart = (e) => { const v = e.target.value; setF((p) => ({ ...p, startDate: v, endDate: v ? shiftEnd(p.endDate, p.startDate, v) : p.endDate })); };
  const problem = !f.name?.trim() ? 'Give it a name to save.'
    : f.startDate && f.endDate && f.endDate < f.startDate ? 'The end date is before the start date.' : null;
  const save = () => { if (problem) { setTried(true); return; } onSave(formToPlan(f, initial)); };
  const noteText = [f.reason, f.watchFor, f.condition].map((v) => String(v ?? '').trim()).filter(Boolean)[0];
  return (
    <div className="u-screen ppm-edit">
      <NavBar back={onCancel} backLabel="Cancel" title={initial ? 'Edit' : 'Add to plan'} />
      <div className="ppm-scroll">
        <div className="u-group">
          <label className="u-field"><span>Name</span><input value={f.name ?? ''} onChange={set('name')} placeholder="Zinc carnosine" autoFocus={!initial} /></label>
          <label className="u-field"><span>Dose</span><input inputMode="decimal" value={f.dose ?? ''} onChange={set('dose')} placeholder="None" /><input className="ppm-unit" value={f.unit ?? ''} onChange={set('unit')} placeholder="unit" aria-label="Unit" /></label>
          <label className="u-field"><span>How often</span><input value={f.frequency ?? ''} onChange={set('frequency')} placeholder="Daily with food" /></label>
        </div>
        <div className="u-group">
          <label className="u-field"><span>Starts</span><input type="date" value={f.startDate || ''} onChange={setStart} /></label>
          <label className="u-field"><span>Ends</span><input type="date" value={f.endDate || ''} onChange={set('endDate')} />
            {f.endDate && <button type="button" className="ppm-clear" aria-label="No end date" onClick={(e) => { e.preventDefault(); setF((p) => ({ ...p, endDate: '' })); }}>×</button>}
          </label>
        </div>
        <div className="u-group">
          <label className="u-field"><span>Type</span>
            <select value={f.kind} onChange={set('kind')}>{KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select><i />
          </label>
          <button type="button" className="u-field" onClick={() => setNotes(true)}><span>Notes</span><b className={noteText ? undefined : 'unset'}>{noteText || 'Why, watch for'}</b><i /></button>
        </div>
        {tried && problem && <p className="u-note u-bad" role="alert">{problem}</p>}
        <div className="ppm-acts">
          <button type="button" className="u-btn primary wide big" onClick={save}>Save</button>
          {onRemove && <button type="button" className="u-btn danger wide" onClick={() => onRemove(initial)}>Remove from plan</button>}
        </div>
      </div>
      {notes && <NotesSheet f={f} set={set} onClose={() => setNotes(false)} />}
    </div>
  );
}

export default function PlanPhone({
  items, todayKey, error, backLabel, onClose, startNew, undoBar,
  onAddToList, onEnd, onSaveEdit, onCreate, onRemove, onEditLinked,
}) {
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState(startNew ? {} : null); // null | {} (new) | item (edit)
  const groups = useMemo(() => phoneGroups(items, todayKey), [items, todayKey]);
  const open = items.find((i) => i.itemId === openId);
  const section = (title, list) => list.length > 0 && (
    <div key={title}>
      <div className="u-sec">{title}</div>
      <div className="u-list">{list.map((i) => <Row key={i.itemId} item={i} todayKey={todayKey} onOpen={setOpenId} />)}</div>
    </div>
  );
  return (
    <div className="pp mobile ppm">
      <NavBar back={onClose} backLabel={backLabel} title="Protocol plan" />
      {error && <div className="pp-err pp-err-bar">{error}</div>}
      <div className="ppm-scroll">
        {items.length === 0 && <div className="u-empty">Nothing planned yet.</div>}
        {section('Now', groups.active)}
        {section('Next', groups.upcoming)}
        {section('Ended', groups.ended.slice(0, 20))}
      </div>
      {undoBar}
      <button type="button" className="u-fab pp-fab" aria-label="Plan an item" onClick={() => { setOpenId(null); setForm({}); }}>
        <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
      </button>
      {open && !form && (
        <Card
          key={open.itemId} item={open} todayKey={todayKey} onClose={() => setOpenId(null)}
          onEdit={(i) => { if (onEditLinked?.(i)) { setOpenId(null); return; } setForm(i); }} onEnd={onEnd} onAddToList={onAddToList}
        />
      )}
      {form && (
        <EditPage
          initial={form.itemId ? form : null}
          todayKey={todayKey}
          onCancel={() => setForm(null)}
          onRemove={form.itemId ? (i) => { onRemove(i); setForm(null); setOpenId(null); } : null}
          onSave={(data) => {
            if (form.itemId) { onSaveEdit(form, data); setForm(null); return; }
            const id = onCreate(data);
            setForm(null); setOpenId(id || null);
          }}
        />
      )}
    </div>
  );
}
