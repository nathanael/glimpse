// One supplement, other factor or symptom on its own full-screen page: the last two weeks at a glance, each
// setting as a row that opens a sheet to change it, the change log, then Hide and Delete.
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
import { STRIP_COLOR } from './severityStyle';
import { CloseButton, useRiseIn } from './overlay';
import { DosePicker, WhenPicker, scheduleText, useFlowViewport, useFocusOnMount } from './AddFlow';
import './flow.css';

const shortDate = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const dayText = (key) => new Date(`${key}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: key.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric' });

// A tile showing a date; tapping it opens the phone's own date picker (same look as AddFlow's "Other day")
function DateTile({ value, label, onChange, style }) {
  return (
    <label className={value ? 'on' : ''} style={style}>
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

function Sheet({ title, onClose, onSave, children }) {
  return (
    <>
      <div className="fl-sheet-dim" onClick={onClose} />
      <div className="fl-sheet" role="dialog" aria-label={title}>
        <h2>{title}</h2>
        {children}
        <button type="button" className="fl-next" onClick={onSave}>Save</button>
      </div>
    </>
  );
}

export default function ItemPage({ kind, id, stackItems, setStackItems, stackEntries, symptoms, setSymptoms, entries, timePeriods = [], inputItems = [], setInputItems, inputEntries = {}, plan = null, onEditPlan, onDelete, setLastAction, onClose }) {
  const rootRef = useRef(null);
  useRiseIn(rootRef);
  useFlowViewport(rootRef);
  const isFactor = kind === 'factor';
  const isSupp = kind === 'supplement';
  const item = (isSupp ? stackItems : isFactor ? inputItems : symptoms).find((i) => i.id === id);
  const [sheet, setSheet] = useState(null);   // which setting is being changed
  const [draft, setDraft] = useState({});

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') (sheet ? setSheet(null) : onClose()); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, sheet]);

  const today = useMemo(() => new Date(), []);
  const keys = useMemo(() => getStripDateKeys(today, 14), [today]);
  useEffect(() => { if (!item || item.deletedAt) onClose(); }, [item, onClose]);
  if (!item) return null;

  const patch = (p) => (isSupp
    ? setStackItems((prev) => prev.map((i) => (i.id === id ? applySupplementPatch(i, p) : i)))
    : isFactor ? setInputItems((prev) => prev.map((i) => (i.id === id ? applyInputPatch(i, p) : i)))
    : setSymptoms((prev) => prev.map((s) => (s.id === id ? applySymptomPatch(s, p) : s))));

  const open = (which) => {
    setDraft({
      name: item.name,
      note: item.description || '',
      dose: item.defaultDose ? String(item.defaultDose) : '',
      unit: item.unit || (isFactor ? '' : 'mg'),
      schedule: item.schedule || { type: 'daily' },
      time: item.timeOfDay || null,
      group: item.group || null,
      start: plan?.startDate || null,
      end: plan?.endDate || null,
    });
    setSheet(which);
  };
  const set = (k) => (v) => setDraft((d) => ({ ...d, [k]: v }));

  const save = () => {
    if (sheet === 'name' && draft.name.trim()) patch({ name: draft.name.trim() });
    if (sheet === 'note') patch({ description: draft.note.trim() });
    if (sheet === 'unit') patch({ unit: draft.unit.trim() || null });
    if (sheet === 'dose') patch({ defaultDose: parseFloat(draft.dose) || 0, unit: draft.unit });
    if (sheet === 'when') {
      const startDate = item.schedule?.startDate || getDateKey(new Date());
      const s = draft.schedule.type === 'days' ? { type: 'days', days: draft.schedule.days, startDate }
        : draft.schedule.type === 'interval' ? { type: 'interval', interval: draft.schedule.interval, startDate: draft.schedule.startDate || startDate }
        : { type: 'daily', startDate };
      patch({ schedule: s, timeOfDay: draft.time || null });
    }
    if (sheet === 'dates' && draft.start) {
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
    patch({ active: hidden });
    setLastAction(hidden ? `Restored ${item.name}` : `${item.name} hidden (history kept)`);
    if (!hidden) onClose();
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
    <div className={`fl ${isSupp || isFactor ? '' : 'sym'}`} ref={rootRef} role="dialog" aria-label={item.name}>
      <div className="fl-in">
        <div className="fl-top"><span style={{ marginRight: 'auto', fontSize: 14, color: '#9ca3af' }}>Saves as you go</span><CloseButton onClick={onClose} /></div>
        <div className="fl-body">
          <h1 style={{ margin: '22px 0 4px' }}>{item.name}</h1>
          <p className="fl-sub" style={{ margin: 0 }}>
            {isFactor ? `${INPUT_CATEGORIES.find((c) => c.id === item.category)?.label || 'Habit'}${item.autoRepeat ? ' · repeats daily' : ''}` : isSupp ? `${item.defaultDose ? `${item.defaultDose} ${item.unit} · ` : ''}${scheduleText(item.schedule)}` : isWellbeing(item) ? 'Wellbeing, higher is better' : 'Symptom'}
            {hidden ? ' · hidden' : ''}
          </p>
          <div className="fl-strip">
            {strip.map((d) => (isSupp || isFactor
              ? <i key={d.k} className={d.cls} />
              : <i key={d.k} style={d.v === null || d.v === undefined ? undefined : { background: STRIP_COLOR[colorIndex(item, Math.round(d.v))] }} />))}
          </div>
          <div className="fl-strip-l"><span>2 weeks ago</span><span>Today</span></div>

          <div style={{ marginTop: 14 }}>
            <button type="button" className="fl-field" onClick={() => open('name')}><span>Name</span><b>{item.name}</b><i /></button>
            {isSupp && <button type="button" className="fl-field" onClick={() => open('dose')}><span>Dose</span><b>{item.defaultDose ? `${item.defaultDose} ${item.unit}` : 'No set dose'}</b><i /></button>}
            {isSupp && <button type="button" className="fl-field" onClick={() => open('when')}><span>When</span><b>{scheduleText(item.schedule)}{item.timeOfDay ? ` · ${timeLabel(item.timeOfDay)}` : ''}</b><i /></button>}
            {isFactor && (
              <>
                <label className="fl-field">
                  <span>Kind</span>
                  <select value={item.category || 'food'} onChange={(e) => patch({ category: e.target.value })}>
                    {INPUT_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                  </select>
                </label>
                <button type="button" className="fl-field" onClick={() => open('unit')}><span>Counted in</span><b style={item.unit ? undefined : { color: '#6b7280' }}>{item.unit || 'No unit'}</b><i /></button>
                <label className="fl-field">
                  <span>Rapid entry</span>
                  <select value={item.askDaily === false ? 'no' : 'yes'} onChange={(e) => patch({ askDaily: e.target.value === 'yes' })}>
                    <option value="yes">Ask daily</option>
                    <option value="no">Don’t ask</option>
                  </select>
                </label>
                <label className="fl-field">
                  <span>Tomorrow</span>
                  <select value={item.autoRepeat ? 'yes' : 'no'} onChange={(e) => patch({ autoRepeat: e.target.value === 'yes' })}>
                    <option value="yes">Repeat a Yes</option>
                    <option value="no">Ask fresh</option>
                  </select>
                </label>
              </>
            )}
            {!isSupp && !isFactor && !isWellbeing(item) && <button type="button" className="fl-field" onClick={() => open('group')}><span>Group</span><b>{item.group || 'None'}</b><i /></button>}
            {!isSupp && !isFactor && timePeriods.length > 1 && (
              <label className="fl-field">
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
            <button type="button" className="fl-field" onClick={() => open('note')}><span>Description</span><b style={item.description ? undefined : { color: '#6b7280' }}>{item.description || 'Add a description'}</b><i /></button>
            {isSupp && plan && (planEnded
              ? <div className="fl-field"><span>Plan dates</span><b>{planDates}</b></div>
              : <button type="button" className="fl-field" onClick={() => open('dates')}><span>Plan dates</span><b>{planDates}</b><i /></button>)}
          </div>

          {history.length > 0 && (
            <>
              <div className="fl-lbl">CHANGES</div>
              <div className="fl-log">{history.map((h, i) => <div key={i}><span>{shortDate(h.at)}</span>{h.text}</div>)}</div>
            </>
          )}
        </div>
        <div className="fl-foot">
          <div className="fl-pair">
            <button type="button" onClick={toggleHidden}>{hidden ? 'Restore' : 'Hide'}</button>
            {onDelete && <button type="button" className="danger" onClick={() => { onDelete(item); onClose(); }}>Delete</button>}
          </div>
        </div>
      </div>

      {sheet === 'name' && (
        <Sheet title="Name" onClose={() => setSheet(null)} onSave={save}>
          <SheetInput className="fl-input big" value={draft.name} onChange={(e) => set('name')(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
        </Sheet>
      )}
      {sheet === 'note' && (
        <Sheet title="Description" onClose={() => setSheet(null)} onSave={save}>
          <SheetInput className="fl-input" value={draft.note} placeholder="e.g. with dinner, for sleep" onChange={(e) => set('note')(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
        </Sheet>
      )}
      {sheet === 'unit' && (
        <Sheet title="Counted in" onClose={() => setSheet(null)} onSave={save}>
          <SheetInput className="fl-input" value={draft.unit} maxLength={24} placeholder="e.g. drinks, minutes" onChange={(e) => set('unit')(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
        </Sheet>
      )}
      {sheet === 'dose' && (
        <Sheet title="Dose" onClose={() => setSheet(null)} onSave={save}>
          <DosePicker dose={draft.dose} setDose={set('dose')} unit={draft.unit} setUnit={set('unit')} />
          <p className="fl-hint" style={{ textAlign: 'center' }}>Applies from now. Days already logged keep their dose.</p>
        </Sheet>
      )}
      {sheet === 'when' && (
        <Sheet title="When" onClose={() => setSheet(null)} onSave={save}>
          <WhenPicker schedule={draft.schedule} setSchedule={set('schedule')} time={draft.time} setTime={set('time')} />
        </Sheet>
      )}
      {sheet === 'dates' && (
        <Sheet title="Plan dates" onClose={() => setSheet(null)} onSave={save}>
          <div className="fl-lbl">STARTS</div>
          <div className="fl-start">
            <DateTile value={draft.start} label="Start date" style={{ gridColumn: '1 / -1' }}
              onChange={(v) => setDraft((d) => ({ ...d, start: v, end: d.end && d.end < v ? v : d.end }))} />
          </div>
          <div className="fl-lbl">ENDS</div>
          <div className="fl-start">
            <DateTile value={draft.end} label="Pick end date" style={{ gridColumn: 'span 2' }}
              onChange={(v) => setDraft((d) => ({ ...d, end: d.start && v < d.start ? d.start : v }))} />
            <button type="button" className={draft.end ? '' : 'on'} aria-pressed={!draft.end} onClick={() => set('end')(null)}>No end</button>
          </div>
          {plan.planned && (plan.planned.startDate !== undefined || plan.planned.endDate !== undefined) && (
            <p className="fl-hint" style={{ textAlign: 'center' }}>
              The plan said {[plan.planned.startDate !== undefined && `start ${plan.planned.startDate ? dayText(plan.planned.startDate) : 'unset'}`, plan.planned.endDate !== undefined && `end ${plan.planned.endDate ? dayText(plan.planned.endDate) : 'open'}`].filter(Boolean).join(', ')}.
            </p>
          )}
        </Sheet>
      )}
      {sheet === 'group' && (
        <Sheet title="Group" onClose={() => setSheet(null)} onSave={save}>
          <div className="fl-chips">
            {groups.map((g) => <button key={g} type="button" className={draft.group === g ? 'on' : ''} onClick={() => set('group')(draft.group === g ? null : g)}>{g}</button>)}
            <button type="button" className={!draft.group ? 'on' : ''} onClick={() => set('group')(null)}>None</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
