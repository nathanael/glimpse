// One supplement, other factor or symptom on its own full-screen page: the last two weeks at a glance, each
// setting as a row that opens a sheet to change it, the change log, then Save (closes), Hide and Delete.
// Opened by swiping a row left and tapping Edit. Every change saves as it is made, through the
// same patch helpers the edit lists use, so history entries are recorded the same way.

import { useEffect, useMemo, useRef, useState } from 'react';
import { getDateKey, isScheduledForDate } from '../utils/helpers';
import { getStripDateKeys, getSeverityStrip } from '../utils/listHelpers';
import { applySupplementPatch, formatSupplementChange, applyInputPatch, formatInputChange } from '../utils/protocolHistory';
import { INPUT_CATEGORIES } from '../utils/constants';
import { isYes, isNo } from '../utils/dailyFactors';
import { applySymptomPatch, formatSymptomChange } from '../utils/symptomHistory';
import { availableGroups, nextGroupOrder } from '../utils/symptomGroups';
import { isWellbeing, colorIndex } from '../utils/wellbeing';
import { timeLabel } from '../utils/timeOfDay';
import { shiftEnd } from '../protocolPlan/plan';
import { hasSteps, doseOn, stepRows, fromRows, newStep, rangeText, defDoseNow } from '../protocolPlan/doseSteps';
import { STRIP_COLOR } from './severityStyle';
import { CloseButton, useRiseIn } from './overlay';
import NavBar from './NavBar';
import { DosePicker, WhenPicker, scheduleText, useFlowViewport, useFocusOnMount } from './AddFlow';
import './flow.css';

const shortDate = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const dayText = (key) => new Date(`${key}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: key.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric' });

// A tile showing a date; tapping it opens the phone's own date picker (same look as AddFlow's "Other day")
function DateTile({ value, label, onChange, className = '' }) {
  return (
    <label className={`${className}${value ? ' on' : ''}`}>
      <span>{value ? dayText(value) : label}</span>
      <input type="date" aria-label={label} value={value || ''} onChange={(e) => e.target.value && onChange(e.target.value)} />
    </label>
  );
}

// A sheet's text field, focused as the sheet opens without the page jumping to it
function SheetInput(props) {
  const ref = useRef(null);
  useFocusOnMount(ref);
  return <input ref={ref} enterKeyHint="done" {...props} />;
}

function SheetArea(props) {
  const ref = useRef(null);
  useFocusOnMount(ref);
  return <textarea ref={ref} {...props} />;
}

function Sheet({ title, onClose, onSave, children }) {
  return (
    <>
      <div className="u-scrim fl-sheet-dim" onClick={onClose} />
      <div className="u-sheet fl-sheet" role="dialog" aria-label={title}>
        <h2>{title}</h2>
        {children}
        <button type="button" className="u-btn primary wide big" onClick={onSave}>Save</button>
      </div>
    </>
  );
}

export default function ItemPage({ kind, id, stackItems, setStackItems, stackEntries, symptoms, setSymptoms, entries, timePeriods = [], inputItems = [], setInputItems, inputEntries = {}, plan = null, onEditPlan, onClearPlan, onHide, onDelete, setLastAction, backLabel, order, onStep, onClose }) {
  const rootRef = useRef(null);
  useRiseIn(rootRef);
  useFlowViewport(rootRef);
  const isFactor = kind === 'factor';
  const isSupp = kind === 'supplement';
  const item = (isSupp ? stackItems : isFactor ? inputItems : symptoms).find((i) => i.id === id);
  const [sheet, setSheet] = useState(null);   // which setting is being changed
  const [draft, setDraft] = useState({});
  const [datesTried, setDatesTried] = useState(false); // Save pressed on dates that can't be saved

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') (sheet ? setSheet(null) : onClose()); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, sheet]);

  const today = useMemo(() => new Date(), []);
  const keys = useMemo(() => getStripDateKeys(today, 14), [today]);
  const todayKey = getDateKey(today);
  useEffect(() => { if (!item || item.deletedAt) onClose(); }, [item, onClose]);
  if (!item) return null;
  // Previous / next through the list this page was opened from (order = its ids, top to bottom)
  const at = order && onStep ? order.indexOf(id) : -1;
  const step = (dir) => {
    const next = order[at + dir];
    if (!next) return;
    setSheet(null);
    onStep(next);
    rootRef.current?.querySelector('.fl-body')?.scrollTo?.({ top: 0 });
  };

  const patch = (p) => (isSupp
    ? setStackItems((prev) => prev.map((i) => (i.id === id ? applySupplementPatch(i, p) : i)))
    : isFactor ? setInputItems((prev) => prev.map((i) => (i.id === id ? applyInputPatch(i, p) : i)))
    : setSymptoms((prev) => prev.map((s) => (s.id === id ? applySymptomPatch(s, p) : s))));

  // Planned dose changes live on the plan item, so any supplement still on the plan (or the list) can have them
  const canStep = isSupp && !!plan && plan.status !== 'ended';
  const stepping = canStep && hasSteps(plan);
  const open = (which) => {
    const rows = stepRows(stepping ? plan : { dose: item.defaultDose || '' });
    const curDate = stepping ? doseOn(plan, todayKey).date : null;
    setDraft({
      rows,
      sel: Math.max(0, rows.findIndex((r) => r.date === curDate)),
      name: item.name,
      note: item.description || '',
      notes: item.notes || '',
      unit: item.unit || (isFactor ? '' : 'mg'),
      schedule: item.schedule || { type: 'daily' },
      time: item.timeOfDay || null,
      group: item.group || null,
      start: plan?.startDate || null,
      end: plan?.endDate || null,
      reason: plan?.reason || '',
      watchFor: plan?.watchFor || '',
    });
    setDatesTried(false);
    setSheet(which);
  };
  const set = (k) => (v) => setDraft((d) => ({ ...d, [k]: v }));
  const datesWrong = sheet === 'dates' && !!(draft.start && draft.end && draft.end < draft.start);

  const save = () => {
    // A plan item tied to this one keeps the same name and dose
    const planLive = plan && !plan.fromList && plan.status !== 'ended';
    if (sheet === 'name' && draft.name.trim()) {
      patch({ name: draft.name.trim() });
      if (planLive && draft.name.trim() !== plan.name) onEditPlan(plan, { name: draft.name.trim() });
    }
    if (sheet === 'why' && planLive) {
      const fields = {};
      if (draft.reason.trim() !== (plan.reason || '')) fields.reason = draft.reason.trim() || null;
      if (draft.watchFor.trim() !== (plan.watchFor || '')) fields.watchFor = draft.watchFor.trim() || null;
      if (Object.keys(fields).length) onEditPlan(plan, fields);
    }
    if (sheet === 'note') patch({ description: draft.note.trim() });
    if (sheet === 'notes') patch({ notes: draft.notes.trim() });
    if (sheet === 'unit') patch({ unit: draft.unit.trim() || null });
    if (sheet === 'dose' && canStep && (draft.rows.length > 1 || stepping)) {
      // The dose in force today goes on the list now; later changes apply on their day (App)
      const { dose, doseSteps } = fromRows(draft.rows, plan.startDate);
      patch({ ...defDoseNow({ dose, doseSteps }, todayKey), unit: draft.unit });
      onEditPlan(plan, { dose, unit: draft.unit || null, doseSteps });
    } else if (sheet === 'dose') {
      const d = parseFloat(draft.rows[0].dose) || 0;
      patch({ defaultDose: d, unit: draft.unit });
      if (planLive && isSupp) onEditPlan(plan, { dose: d || null, unit: draft.unit || null });
    }
    if (sheet === 'when') {
      const startDate = item.schedule?.startDate || getDateKey(new Date());
      const s = draft.schedule.type === 'days' ? { type: 'days', days: draft.schedule.days, startDate }
        : draft.schedule.type === 'interval' ? { type: 'interval', interval: draft.schedule.interval, startDate: draft.schedule.startDate || startDate }
        : { type: 'daily', startDate };
      patch({ schedule: s, timeOfDay: draft.time || null });
    }
    if (sheet === 'dates') {
      // An end before the start can't be saved: say so and keep the sheet open (it used to snap the
      // end back to the start without a word, so the change looked like it never saved)
      if (datesWrong) { setDatesTried(true); return; }
      const fields = {};
      if (draft.start !== (plan.startDate || null)) fields.startDate = draft.start;
      if (draft.end !== (plan.endDate || null)) fields.endDate = draft.end;
      if (Object.keys(fields).length) onEditPlan(plan, fields);
    }
    if (sheet === 'group') {
      const g = draft.group;
      if (!g) patch({ group: null });
      else {
        const member = symptoms.find((s) => s.group === g && typeof s.groupOrder === 'number');
        patch({ group: g, groupOrder: member ? member.groupOrder : nextGroupOrder(symptoms) });
      }
    }
    setSheet(null);
  };

  const hidden = !item.active;
  const toggleHidden = () => {
    if (hidden) { patch({ active: true }); setLastAction(`Brought back ${item.name}`); return; }
    const r = onHide?.(item); // 'ask' = on the plan: asks Delay start / Stop it first
    if (r === 'ask') return;
    if (!r) { patch({ active: false }); setLastAction(`Removed ${item.name} · history kept`); }
    onClose();
  };

  // Last 14 days: taken / rated, or not due
  const strip = isFactor
    ? keys.map((k) => { const e = inputEntries[`${k}-${id}`]; return { k, cls: isYes(e) ? 'y' : isNo(e) ? 'skip' : '' }; })
    : isSupp
    ? keys.map((k) => ({ k, cls: stackEntries[`${k}-${id}`] ? 'y' : isScheduledForDate(item.schedule, new Date(`${k}T12:00:00`)) ? '' : 'skip' }))
    : getSeverityStrip(entries, id, keys).map((v, i) => ({ k: keys[i], v }));

  const history = (item.history || []).map((h) => ({ at: h.timestamp, text: isSupp ? formatSupplementChange(h, item.unit) : isFactor ? formatInputChange(h) : formatSymptomChange(h) }))
    .filter((h) => h.text).reverse().slice(0, 6);
  const planEnded = plan?.status === 'ended';
  const planDates = plan && (plan.startDate
    ? `${dayText(plan.startDate)}${(planEnded && plan.endedOn) || plan.endDate ? ` → ${dayText((planEnded && plan.endedOn) || plan.endDate)}` : ' · no end'}`
    : 'Not set');
  const groups = availableGroups(symptoms);

  return (
    <div className={`u-screen fl ${isSupp || isFactor ? '' : 'sym'}`} ref={rootRef} role="dialog" aria-label={item.name}>
      <div className="fl-in">
        {backLabel ? (
          <NavBar back={onClose} backLabel={backLabel} title="Edit"><span className="fl-saves">Saves as you go</span></NavBar>
        ) : (
          <div className="fl-top"><span className="fl-saves">Saves as you go</span><CloseButton onClick={onClose} /></div>
        )}
        <div className="fl-body">
          <h1 className="fl-item">{item.name}</h1>
          <p className="fl-sub fl-item-sub">
            {isFactor ? `${INPUT_CATEGORIES.find((c) => c.id === item.category)?.label || 'Habit'}${item.autoRepeat ? ' · repeats daily' : ''}` : isSupp ? `${item.defaultDose ? `${item.defaultDose} ${item.unit} · ` : ''}${scheduleText(item.schedule)}` : isWellbeing(item) ? 'Wellbeing, higher is better' : 'Symptom'}
            {hidden ? ' · removed' : ''}
          </p>
          <div className="fl-strip">
            {strip.map((d) => (isSupp || isFactor
              ? <i key={d.k} className={d.cls} />
              : <i key={d.k} className={d.v === null || d.v === undefined ? undefined : 'v'} style={d.v === null || d.v === undefined ? undefined : { '--c': STRIP_COLOR[colorIndex(item, Math.round(d.v))] }} />))}
          </div>
          <div className="fl-strip-l"><span>2 weeks ago</span><span>Today</span></div>

          <div className="u-group fl-fields">
            <button type="button" className="u-field" onClick={() => open('name')}><span>Name</span><b>{item.name}</b><i /></button>
            {isSupp && <button type="button" className="u-field" onClick={() => open('dose')}><span>Dose</span><b>{stepping ? rangeText({ ...plan, unit: item.unit }) : item.defaultDose ? `${item.defaultDose} ${item.unit}` : 'No set dose'}</b><i /></button>}
            {isSupp && <button type="button" className="u-field" onClick={() => open('when')}><span>When</span><b>{scheduleText(item.schedule)}{item.timeOfDay ? ` · ${timeLabel(item.timeOfDay)}` : ''}</b><i /></button>}
            {isFactor && (
              <>
                <label className="u-field">
                  <span>Kind</span>
                  <select value={item.category || 'food'} onChange={(e) => patch({ category: e.target.value })}>
                    {INPUT_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                  </select>
                </label>
                <button type="button" className="u-field" onClick={() => open('unit')}><span>Counted in</span><b className={item.unit ? undefined : 'unset'}>{item.unit || 'No unit'}</b><i /></button>
                <label className="u-field">
                  <span>Rapid entry</span>
                  <select value={item.askDaily === false ? 'no' : 'yes'} onChange={(e) => patch({ askDaily: e.target.value === 'yes' })}>
                    <option value="yes">Ask daily</option>
                    <option value="no">Don’t ask</option>
                  </select>
                </label>
                <label className="u-field">
                  <span>Tomorrow</span>
                  <select value={item.autoRepeat ? 'yes' : 'no'} onChange={(e) => patch({ autoRepeat: e.target.value === 'yes' })}>
                    <option value="yes">Repeat a Yes</option>
                    <option value="no">Ask fresh</option>
                  </select>
                </label>
              </>
            )}
            {!isSupp && !isFactor && !isWellbeing(item) && <button type="button" className="u-field" onClick={() => open('group')}><span>Group</span><b>{item.group || 'None'}</b><i /></button>}
            {!isSupp && !isFactor && timePeriods.length > 1 && (
              <label className="u-field">
                <span>Shows in</span>
                <select
                  value={item.applicablePeriods?.length === 1 ? item.applicablePeriods[0] : 'all'}
                  onChange={(e) => patch({ applicablePeriods: e.target.value === 'all' ? null : [e.target.value] })}
                >
                  <option value="all">{timePeriods.map((p) => p.label).join(' and ')}</option>
                  {timePeriods.map((p) => <option key={p.id} value={p.id}>{p.label} only</option>)}
                </select>
              </label>
            )}
            <button type="button" className="u-field" onClick={() => open('note')}><span>Subtitle</span><b className={item.description ? undefined : 'unset'}>{item.description || 'Add subtitle'}</b><i /></button>
            <button type="button" className="u-field" onClick={() => open('notes')}><span>Notes</span><b className={item.notes ? undefined : 'unset'}>{item.notes || 'Why, how, what to watch'}</b><i /></button>
            {(isSupp || isFactor) && plan && (planEnded
              ? <div className="u-field"><span>Plan dates</span><b>{planDates}</b></div>
              : <button type="button" className="u-field" onClick={() => open('dates')}><span>Plan dates</span><b className={plan.fromList ? 'unset' : undefined}>{plan.fromList ? 'Add a schedule' : planDates}</b><i /></button>)}
            {plan && !plan.fromList && !planEnded && (
              <button type="button" className="u-field" onClick={() => open('why')}><span>Plan why</span><b className={plan.reason || plan.watchFor ? undefined : 'unset'}>{plan.reason || plan.watchFor || 'Why, what to watch for'}</b><i /></button>
            )}
          </div>

          {history.length > 0 && (
            <>
              <div className="u-sec">CHANGES</div>
              <div className="fl-log">{history.map((h, i) => <div key={i}><span>{shortDate(h.at)}</span>{h.text}</div>)}</div>
            </>
          )}
        </div>
        <div className="fl-foot">
          {/* Changes save as they're made. Opened from a list: previous · Done · next in one row */}
          {at >= 0 && order.length > 1 ? (
            <div className="fl-steps">
              <button type="button" className="fl-step" aria-label="Previous" disabled={at === 0} onClick={() => step(-1)}><svg viewBox="0 0 24 24"><polyline points="15 18 9 12 15 6" /></svg></button>
              <button type="button" className="u-btn primary big" onClick={onClose}>Done</button>
              <button type="button" className="fl-step" aria-label="Next" disabled={at === order.length - 1} onClick={() => step(1)}><svg viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6" /></svg></button>
            </div>
          ) : (
            <button type="button" className="u-btn primary wide big" onClick={onClose}>Save</button>
          )}
          <div className="fl-pair">
            {/* Active: one Remove (history kept). Removed: Bring back, or Delete for good */}
            {hidden ? (
              <>
                <button type="button" className="u-btn" onClick={toggleHidden}>Bring back</button>
                {onDelete && <button type="button" className="u-btn danger" onClick={() => { onDelete(item); onClose(); }}>Delete for good</button>}
              </>
            ) : <button type="button" className="u-btn wide" onClick={toggleHidden}>Remove</button>}
          </div>
        </div>
      </div>

      {sheet === 'name' && (
        <Sheet title="Name" onClose={() => setSheet(null)} onSave={save}>
          <SheetInput className="u-input big" value={draft.name} onChange={(e) => set('name')(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
        </Sheet>
      )}
      {sheet === 'note' && (
        <Sheet title="Subtitle" onClose={() => setSheet(null)} onSave={save}>
          <SheetInput className="u-input" value={draft.note} maxLength={60} placeholder="Short, e.g. HCl or Glycinate" onChange={(e) => set('note')(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
          <p className="u-hint u-center">Shows under the name in lists. Longer text goes in Notes.</p>
        </Sheet>
      )}
      {sheet === 'notes' && (
        <Sheet title="Notes" onClose={() => setSheet(null)} onSave={save}>
          <SheetArea className="u-input" rows={9} value={draft.notes} placeholder="Why you started it, how to take it, what to watch for" onChange={(e) => set('notes')(e.target.value)} />
          <p className="u-hint u-center">Only shown here. Claude can read it.</p>
        </Sheet>
      )}
      {sheet === 'why' && (
        <Sheet title="Plan" onClose={() => setSheet(null)} onSave={save}>
          <div className="u-sec">WHY</div>
          <SheetArea className="u-input" rows={4} value={draft.reason} placeholder="What it is for" onChange={(e) => set('reason')(e.target.value)} />
          <div className="u-sec">WATCH FOR</div>
          <SheetArea className="u-input" rows={3} value={draft.watchFor} placeholder="Effects to notice" onChange={(e) => set('watchFor')(e.target.value)} />
        </Sheet>
      )}
      {sheet === 'unit' && (
        <Sheet title="Counted in" onClose={() => setSheet(null)} onSave={save}>
          <SheetInput className="u-input" value={draft.unit} maxLength={24} placeholder="e.g. drinks, minutes" onChange={(e) => set('unit')(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
        </Sheet>
      )}
      {sheet === 'dose' && (
        <Sheet title="Dose" onClose={() => setSheet(null)} onSave={save}>
          {/* One dose, or a dose per date (planned increases or decreases): tap a row, set its dose below */}
          {draft.rows.length > 1 && (
            <div className="fl-dsteps">
              {draft.rows.map((r, i) => (
                <div key={i} className={`fl-dstep${i === draft.sel ? ' on' : ''}`} onClick={() => setDraft((d) => ({ ...d, sel: i }))}>
                  {i === 0
                    ? <span className="fl-dstep-d">{plan.startDate ? `From ${new Date(`${plan.startDate}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : 'Start'}</span>
                    : (
                      <label className="fl-dstep-d on">
                        <span>{new Date(`${r.date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
                        <input type="date" aria-label="Date of this change" value={r.date} min={plan.startDate || undefined}
                          onChange={(e) => e.target.value && setDraft((d) => ({ ...d, rows: d.rows.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)) }))} />
                      </label>
                    )}
                  <b>{r.dose || '–'} {draft.unit}</b>
                  {i > 0 && (
                    <button type="button" className="fl-dstep-x" aria-label="Remove this change"
                      onClick={(e) => { e.stopPropagation(); setDraft((d) => ({ ...d, rows: d.rows.filter((_, j) => j !== i), sel: Math.min(d.sel >= i ? d.sel - 1 : d.sel, d.rows.length - 2) })); }}>×</button>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className={draft.rows.length > 1 ? 'fl-dsheet' : undefined}>
            <DosePicker dose={draft.rows[draft.sel]?.dose ?? ''} unit={draft.unit} setUnit={set('unit')}
              setDose={(v) => setDraft((d) => ({ ...d, rows: d.rows.map((x, j) => (j === d.sel ? { ...x, dose: v } : x)) }))} />
          </div>
          {canStep && (
            <button type="button" className="u-btn ghost wide fl-dstep-add"
              onClick={() => setDraft((d) => ({ ...d, rows: [...d.rows, newStep(d.rows, todayKey)], sel: d.rows.length }))}>+ Add a change</button>
          )}
          {draft.rows.length === 1 && <p className="u-hint u-center">Applies from now. Days already logged keep their dose.</p>}
        </Sheet>
      )}
      {sheet === 'when' && (
        <Sheet title="When" onClose={() => setSheet(null)} onSave={save}>
          <WhenPicker schedule={draft.schedule} setSchedule={set('schedule')} time={draft.time} setTime={set('time')} />
        </Sheet>
      )}
      {sheet === 'dates' && (
        // Closing it any way keeps the dates: on iPhone the tap that dismisses the date picker can land
        // on the dimmed backdrop, which used to close the sheet and drop the change.
        <Sheet title="Plan dates" onClose={save} onSave={save}>
          <div className="u-sec">STARTS</div>
          <div className="u-chips u-tiles">
            <DateTile value={draft.start} label="Start date" className="wide"
              onChange={(v) => setDraft((d) => ({ ...d, start: v, end: shiftEnd(d.end, d.start, v) }))} />
          </div>
          <div className="u-sec">ENDS</div>
          <div className="u-chips u-tiles">
            <DateTile value={draft.end} label="Pick end date" className="span2"
              onChange={set('end')} />
            <button type="button" className={draft.end ? '' : 'on'} aria-pressed={!draft.end} onClick={() => set('end')(null)}>No end</button>
          </div>
          {!plan.fromList && onClearPlan && (
            <button type="button" className="u-btn ghost wide" onClick={() => { onClearPlan(plan); setSheet(null); }}>Clear dates · keep taking it</button>
          )}
          {datesWrong && datesTried && <p className="u-hint u-center u-err" role="alert">That’s before it starts ({dayText(draft.start)}).</p>}
          {plan.planned && (plan.planned.startDate !== undefined || plan.planned.endDate !== undefined) && (
            <p className="u-hint u-center">
              The plan said {[plan.planned.startDate !== undefined && `start ${plan.planned.startDate ? dayText(plan.planned.startDate) : 'unset'}`, plan.planned.endDate !== undefined && `end ${plan.planned.endDate ? dayText(plan.planned.endDate) : 'open'}`].filter(Boolean).join(', ')}.
            </p>
          )}
        </Sheet>
      )}
      {sheet === 'group' && (
        <Sheet title="Group" onClose={() => setSheet(null)} onSave={save}>
          <div className="u-chips">
            {groups.map((g) => <button key={g} type="button" className={draft.group === g ? 'on' : ''} onClick={() => set('group')(draft.group === g ? null : g)}>{g}</button>)}
            <button type="button" className={!draft.group ? 'on' : ''} onClick={() => set('group')(null)}>None</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
