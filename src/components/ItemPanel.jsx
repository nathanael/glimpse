import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import './protocolPlan.css';
import { INPUT_CATEGORIES } from '../utils/constants';
import { reconstructStateAtEntry } from '../utils/helpers';
import { applySupplementPatch, applyInputPatch, formatSupplementChange, formatInputChange } from '../utils/protocolHistory';
import { kindOf, SOURCE_LABELS, phaseOf, daysBetween, moveStart } from '../protocolPlan/plan';
import SchedulePicker, { formatSchedule } from './SchedulePicker';
import { DraftInput, ChangeLog } from './listParts';
import { UNITS } from '../utils/units';
import { stepsOf, doseOn, setDoseNow, newStep, stepRows, defDoseNow } from '../protocolPlan/doseSteps';

// The one editor for anything on the protocol. It opens beside the Today checklist and beside the
// Timeline, and edits both halves of an item in place: the list definition (name, dose, schedule:
// what the daily checklist uses) and its plan entry (dates, why, what to watch for).
//   def  – the supplement or factor on the list, or null (a test, or something that hasn't started)
//   plan – its plan item, or null (a factor nobody planned)

const VERDICTS = [
  { value: null, label: 'None' },
  { value: 'testing', label: 'Testing' },
  { value: 'bad', label: 'Bad' },
  { value: 'good', label: 'Good' },
];
const fmt = (key, opts = { month: 'short', day: 'numeric', year: 'numeric' }) =>
  (key ? new Date(`${key}T12:00:00`).toLocaleDateString('en-US', opts) : '');

// A textarea that grows to show all of its text and saves when focus leaves it
function DraftArea({ value, placeholder, onCommit }) {
  const [v, setV] = useState(value || '');
  const ref = useRef(null);
  useEffect(() => setV(value || ''), [value]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [v]);
  return (
    <textarea
      ref={ref} rows={1} value={v} placeholder={placeholder}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => { if (v.trim() !== (value || '')) onCommit(v.trim()); }}
    />
  );
}

export default function ItemPanel({
  def, kind, plan, todayKey, dateKey,
  setStackItems, setInputItems, setStackEntries,
  onEditPlan,       // (planItem, fields): name, dose, dates, why…
  onEnd,            // ({def, kind, plan}, {endReason, outcome}): stop it today
  onRemove,         // ({def, kind, plan}): take it off the protocol (undoable)
  onRestore,        // ({def, kind, plan}): bring a hidden or ended item back
  onDelete,         // (def, kind): delete a hidden item for good
  onClose,
  setLastAction,
}) {
  const [ending, setEnding] = useState(false);
  const [endReason, setEndReason] = useState('');
  const [outcome, setOutcome] = useState('');
  const [more, setMore] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleDraft, setScheduleDraft] = useState(null);
  const id = def?.id || plan?.itemId;
  useEffect(() => { setEnding(false); setMore(false); setScheduleOpen(false); setScheduleDraft(null); setEndReason(''); setOutcome(''); }, [id]);

  const isSupp = kind === 'supplement';
  const phase = plan ? phaseOf(plan, todayKey) : def.active === false ? 'ended' : 'active';
  // Off the list because it was stopped. Something that hasn't started yet is not "hidden".
  const hidden = def ? def.active === false && phase !== 'upcoming' : false;
  const k = plan ? kindOf(plan.kind) : isSupp ? kindOf('supplement') : kindOf('food');
  const kindLabel = !plan && !isSupp ? (INPUT_CATEGORIES.find((c) => c.id === def.category) || INPUT_CATEGORIES[0]).label : k.label;
  const src = plan?.source || {};
  const fromPractitioner = plan && !plan.fromList && plan.author && plan.author !== 'nate';
  const target = { def, kind, plan };

  const patchDef = (p) => (isSupp ? setStackItems : setInputItems)((prev) =>
    prev.map((i) => (i.id === def.id ? (isSupp ? applySupplementPatch : applyInputPatch)(i, p) : i)));
  const rename = (raw) => {
    const name = raw.trim();
    if (!name) return;
    if (def) patchDef({ name });
    if (plan && !plan.fromList) onEditPlan(plan, { name });
  };
  const commitDose = (raw) => {
    const dose = parseFloat(raw);
    if (!Number.isFinite(dose) || dose === def.defaultDose) return;
    patchDef({ defaultDose: dose });
    // Keep the viewed day's entry in step unless its dose was customised
    const key = `${dateKey}-${def.id}`;
    setStackEntries((prev) => (prev[key] && prev[key].dose === def.defaultDose ? { ...prev, [key]: { ...prev[key], dose } } : prev));
    if (plan && stepsOf(plan).length) onEditPlan(plan, setDoseNow(plan, dose, todayKey));
    else if (plan && !plan.fromList) onEditPlan(plan, { dose });
  };
  // Planned dose changes: saved on the plan item; the list dose follows today's
  const steps = isSupp && plan ? stepsOf(plan) : [];
  const stepNow = steps.length ? doseOn(plan, todayKey).date : null;
  const canStep = def && isSupp && plan && phase !== 'ended';
  const saveSteps = (dose, doseSteps) => {
    const next = { dose, doseSteps: stepsOf({ doseSteps: doseSteps.filter((s) => !plan.startDate || s.date > plan.startDate) }) };
    onEditPlan(plan, { ...next, unit: def.unit || null });
    patchDef(defDoseNow(next, todayKey));
  };
  const baseDose = steps.length ? plan.dose : def?.defaultDose;
  const setStep = (i, p) => saveSteps(baseDose, steps.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const addStep = () => saveSteps(baseDose, [...steps, newStep(stepRows({ dose: baseDose, doseSteps: steps }), todayKey)]);
  const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
  const revert = (index) => {
    const state = reconstructStateAtEntry(def.history || [], index);
    if (!state) return;
    patchDef({
      name: state.name || def.name, defaultDose: state.defaultDose ?? def.defaultDose, unit: state.unit || def.unit,
      description: state.description || '', schedule: state.schedule || def.schedule,
    });
    setLastAction?.(`Reverted ${def.name}`);
  };
  const setDate = (field) => (e) => {
    const v = e.target.value || null;
    if (field === 'startDate' && !v) return;
    if (field === 'endDate' && v && plan.startDate && v < plan.startDate) return;
    onEditPlan(plan, field === 'startDate' ? moveStart(plan, v) : { [field]: v });
  };
  const segmented = (options, current, onPick) => (
    <div className="lr-seg">
      {options.map((o) => <button key={String(o.value)} className={current === o.value ? 'on' : ''} onClick={() => onPick(o.value)}>{o.label}</button>)}
    </div>
  );
  const span = plan?.startDate && (plan.endedOn || plan.endDate)
    ? (() => { const d = daysBetween(plan.startDate, plan.endedOn || plan.endDate) + 1; return d % 7 === 0 ? `${d / 7} week${d === 7 ? '' : 's'}` : `${d} days`; })()
    : null;

  const datesNote = [
    span,
    plan?.since && phase !== 'upcoming' && `taking it since ${fmt(plan.since)}`,
    plan?.planned && (plan.planned.startDate !== undefined || plan.planned.endDate !== undefined)
      && `you changed the dates; the plan said ${[plan.planned.startDate !== undefined && `start ${fmt(plan.planned.startDate) || 'unset'}`, plan.planned.endDate !== undefined && `end ${fmt(plan.planned.endDate) || 'open'}`].filter(Boolean).join(', ')}`,
  ].filter(Boolean).join(' · ');
  const status = phase === 'upcoming' ? 'Upcoming' : hidden ? 'Removed' : phase === 'active' ? 'Active' : 'Ended';

  return (
    <div className="pp-detail ip">
      <div className="ip-head">
        <span className="ip-kind" style={{ '--c': k.color }}><i />{kindLabel}</span>
        <span className={`pp-phase ${hidden ? 'ended' : phase}`}>{status}</span>
        <button className="pp-x" aria-label="Close" onClick={onClose}>×</button>
      </div>

      <DraftInput className="ip-name" value={def?.name ?? plan.name} placeholder="Name" onCommit={rename} />

      {def && isSupp && (
        <div className="ip-grid three">
          <label>Dose<DraftInput inputMode="decimal" value={def.defaultDose} onCommit={commitDose} /></label>
          <label>Unit
            <select value={def.unit} onChange={(e) => patchDef({ unit: e.target.value })}>
              {(UNITS.includes(def.unit) ? UNITS : [def.unit, ...UNITS]).map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </label>
          <label>Schedule
            <button type="button" className="ip-chip" onClick={() => { setScheduleOpen((o) => !o); setScheduleDraft(null); }}>{formatSchedule(def.schedule) || 'Daily'}</button>
          </label>
        </div>
      )}
      {canStep && (
        <div className="ip-steps">
          {steps.length > 0 && (
            <>
              <div className="ip-step"><span>{plan.startDate ? `From ${fmt(plan.startDate, { month: 'short', day: 'numeric' })}` : 'Start'}</span>
                <DraftInput inputMode="decimal" value={plan.dose ?? ''} onCommit={(v) => num(v) !== null && saveSteps(num(v), steps)} /><em>{def.unit}</em><i /></div>
              {steps.map((s, i) => (
                <div key={`${s.date}-${i}`} className={`ip-step${s.date === stepNow ? ' now' : ''}`}>
                  <input type="date" aria-label="Date of this change" value={s.date} min={plan.startDate || undefined} onChange={(e) => e.target.value && setStep(i, { date: e.target.value })} />
                  <DraftInput inputMode="decimal" value={s.dose} onCommit={(v) => num(v) !== null && setStep(i, { dose: num(v) })} /><em>{def.unit}</em>
                  <button type="button" className="pp-x" aria-label="Remove this change" onClick={() => saveSteps(baseDose, steps.filter((_, j) => j !== i))}>×</button>
                </div>
              ))}
            </>
          )}
          <button type="button" className="ip-addstep" onClick={addStep}>+ Add a dose change</button>
        </div>
      )}
      {def && isSupp && scheduleOpen && (
        <div className="ip-sched">
          <SchedulePicker schedule={scheduleDraft ?? def.schedule} onChange={setScheduleDraft} />
          {scheduleDraft && (
            <div className="pp-actions">
              <button className="dn-btn primary" onClick={() => { patchDef({ schedule: scheduleDraft }); setScheduleDraft(null); setScheduleOpen(false); }}>Save schedule</button>
              <button className="dn-btn ghost" onClick={() => setScheduleDraft(null)}>Cancel</button>
            </div>
          )}
        </div>
      )}
      {!def && plan && plan.kind !== 'test' && (
        <div className="ip-grid">
          <label>Dose<DraftInput value={plan.dose ?? ''} onCommit={(v) => { const t = v.trim(); const n = Number(t); onEditPlan(plan, { dose: t === '' ? null : Number.isFinite(n) ? n : t }); }} /></label>
          <label>Unit<DraftInput value={plan.unit ?? ''} onCommit={(v) => onEditPlan(plan, { unit: v.trim() || null })} /></label>
        </div>
      )}

      {plan && (
        <div className="ip-grid" title={datesNote || undefined}>
          <label>Start<input type="date" value={plan.startDate || ''} onChange={setDate('startDate')} disabled={phase === 'ended'} /></label>
          <label>{plan.status === 'ended' ? 'Ended' : 'End'}{plan.planned && <em className="ip-edited" title={datesNote}>edited</em>}<input type="date" value={(plan.status === 'ended' && plan.endedOn) || plan.endDate || ''} onChange={setDate('endDate')} disabled={plan.status === 'ended'} /></label>
        </div>
      )}

      {/* One line for how to take it: the note on the list item, falling back to what the plan says */}
      {def
        ? <DraftInput className="ip-line" value={def.description || (plan && !plan.fromList && plan.frequency) || ''} placeholder="How to take it" onCommit={(v) => patchDef({ description: v.trim() })} />
        : plan && plan.kind !== 'test' && <DraftInput className="ip-line" value={plan.frequency ?? ''} placeholder="How to take it" onCommit={(v) => onEditPlan(plan, { frequency: v.trim() || null })} />}
      {plan?.condition && <p className="pp-cond">{plan.condition}</p>}

      {plan && (
        <>
          <label className="ip-field">Why<DraftArea value={plan.fromList ? '' : plan.reason} placeholder="What it is for" onCommit={(v) => onEditPlan(plan, { reason: v || null })} /></label>
          <label className="ip-field">Watch for<DraftArea value={plan.watchFor} placeholder="Side effects, what to note" onCommit={(v) => onEditPlan(plan, { watchFor: v || null })} /></label>
        </>
      )}
      {def && <label className="ip-field">Notes<DraftArea value={def.notes} placeholder="Why it was started, anything to remember" onCommit={(v) => patchDef({ notes: v })} /></label>}
      {plan && (plan.endReason || plan.outcome) && (
        <label className="ip-field">How it ended
          <p className="ip-static">{[plan.endReason, plan.outcome && `Outcome: ${plan.outcome}`].filter(Boolean).join('\n')}</p>
        </label>
      )}

      {def && !isSupp && (
        <div className="ip-factor">
          <div className="lr-field"><label>Category</label>{segmented(INPUT_CATEGORIES.map((c) => ({ value: c.id, label: c.label })), def.category, (v) => patchDef({ category: v }))}</div>
          <div className="lr-field"><label>Verdict</label>{segmented(VERDICTS, def.verdict || null, (v) => patchDef({ verdict: v }))}</div>
          <div className="lr-field"><label>Counted in</label>
            <input className="lr-input boxed" placeholder="drinks, squares (optional)" defaultValue={def.unit || ''} maxLength={24} key={def.id}
              onBlur={(e) => { const u = e.target.value.trim(); if (u !== (def.unit || '')) patchDef({ unit: u || null }); }} />
          </div>
          <div className="lr-field" title="Rapid entry asks about it once a day"><label>Check-in</label>
            {segmented([{ value: true, label: 'Ask daily' }, { value: false, label: 'Don’t ask' }], def.askDaily !== false, (v) => patchDef({ askDaily: v }))}
          </div>
          <div className="lr-field" title="A Yes yesterday checks it today (for daily habits, not for things like alcohol)"><label>Tomorrow</label>
            {segmented([{ value: true, label: 'Repeat' }, { value: false, label: 'Ask fresh' }], !!def.autoRepeat, (v) => patchDef({ autoRepeat: v }))}
          </div>
        </div>
      )}

      {more && def && (
        <div className="ip-morebody">
          <ChangeLog history={def.history} format={isSupp ? (e) => formatSupplementChange(e, def.unit) : formatInputChange} onRevert={isSupp ? revert : null} />
        </div>
      )}

      {ending ? (
        <div className="pp-form ip-end">
          <input autoFocus value={endReason} onChange={(e) => setEndReason(e.target.value)} placeholder="Why stop (optional)" />
          <input value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="What you noticed (optional)" />
          <div className="pp-actions">
            <button className="dn-btn primary" onClick={() => { onEnd(target, { endReason: endReason.trim(), outcome: outcome.trim() }); setEnding(false); }}>End today</button>
            <button className="dn-btn ghost" onClick={() => setEnding(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="ip-foot">
          {hidden || (plan && phase === 'ended') ? (
            <>
              {def && hidden && <button className="dn-btn" onClick={() => onRestore(target)}>Bring back</button>}
              {def && hidden && onDelete && <button className="dn-btn ghost pp-danger" title="Erases it and its entries in 90 days" onClick={() => onDelete(def, kind)}>Delete for good</button>}
            </>
          ) : (
            phase !== 'upcoming' && <button className="dn-btn" title={plan ? 'Stop it today. Its history is kept.' : 'Take it off the list. Its history is kept.'} onClick={() => (plan ? setEnding(true) : onEnd(target, {}))}>{plan ? 'End' : 'Remove'}</button>
          )}
          {plan && <button className="dn-btn ghost pp-danger" title="For something added by mistake. Can be undone." onClick={() => onRemove(target)}>Remove from plan</button>}
          <span className="ip-spacer" />
          {plan && !plan.fromList && (
            <span className="ip-src" title={`${SOURCE_LABELS[src.type] || 'Source'}${src.date ? ` · ${fmt(src.date)}` : ''}${fromPractitioner ? ' · added by Claude. Your changes are kept if the plan is revised.' : ''}`}>
              {src.link ? <a href={src.link} target="_blank" rel="noreferrer">{(SOURCE_LABELS[src.type] || 'Source').split(' · ')[0]}{src.date ? ` · ${fmt(src.date, { month: 'short', day: 'numeric' })}` : ''}</a>
                : <>{(SOURCE_LABELS[src.type] || 'Source').split(' · ')[0]}{src.date ? ` · ${fmt(src.date, { month: 'short', day: 'numeric' })}` : ''}</>}
            </span>
          )}
          {def && <button type="button" className={`ip-hist ${more ? 'on' : ''}`} title="Change history and chart settings" aria-label="History" onClick={() => setMore((m) => !m)}>
            <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
          </button>}
        </div>
      )}
    </div>
  );
}
