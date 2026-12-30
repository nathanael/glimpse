// Adding a blood pressure reading: the top and bottom numbers and pulse on big − / + steppers that
// start at the last reading saved, so a typical entry is a few taps. Tap a number to type it
// instead; hold − or + to run.
//
// Up to three cuff readings can go into one entry ("Add reading", "Add second reading"); Save
// writes their average, keeping each reading on the record too. Nothing is written until Save;
// closing early leaves no trace.
//
// Two ways in. Home's Blood pressure bar opens the entry, with "All readings" under Save. The ⋯
// menu opens the page of readings (BloodPressureHistory.jsx) with the + bottom right, like the
// lists; its entry comes back to the page on Save.

import { useEffect, useRef, useState } from 'react';
import { haptic } from '../utils/helpers';
import { MAX_READINGS, averageReadings, bpCategory, clampField, startingReading, lastLine } from '../utils/bloodPressure';
import { CloseButton, useRiseIn, useDragDismiss } from './overlay';
import NavBar from './NavBar';
import { useFlowViewport } from './AddFlow';
import BloodPressureHistory from './BloodPressureHistory';
import DayBar from './DayBar';
import { bpDayStatus } from '../utils/dayStatus';
import './bloodPressure.css';

// One number with − and + either side. A press steps once at once and, held, keeps stepping.
function Stepper({ field, label, value, onChange, small }) {
  const [draft, setDraft] = useState(null);   // the text being typed, while the field has focus
  const hold = useRef(null);
  const valueRef = useRef(value);
  valueRef.current = value;

  const step = (d) => onChange(clampField(field, valueRef.current + d));
  const stop = () => { clearTimeout(hold.current?.t); clearInterval(hold.current?.i); hold.current = null; };
  useEffect(() => stop, []);
  const press = (d) => ({
    onPointerDown: (e) => {
      if (e.button > 0) return;
      e.preventDefault();
      step(d);
      haptic('light');
      stop();
      hold.current = { t: setTimeout(() => { hold.current.i = setInterval(() => step(d), 70); }, 380) };
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    // The pointer press already stepped; a click with no pointer behind it is the keyboard's.
    onClick: (e) => { if (e.detail === 0) step(d); },
  });

  const commit = () => {
    if (draft !== null && draft !== '') onChange(clampField(field, draft));
    setDraft(null);
  };

  return (
    <div className={`bp-step${small ? ' small' : ''}`}>
      <button type="button" className="u-step bp-pm" aria-label={`Lower ${label}`} {...press(-1)}>−</button>
      <label>
        <small>{label}</small>
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          enterKeyHint="done"
          aria-label={label}
          value={draft ?? String(value)}
          onFocus={(e) => { setDraft(''); e.target.select(); }}
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, '').slice(0, 3))}
          onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          placeholder={String(value)}
        />
      </label>
      <button type="button" className="u-step bp-pm" aria-label={`Raise ${label}`} {...press(1)}>+</button>
    </div>
  );
}

const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export default function BloodPressure({ records, startOn = 'entry', onSave, onDelete, onHome, backLabel = 'Home', onClose }) {
  const rootRef = useRef(null);
  useRiseIn(rootRef);
  useFlowViewport(rootRef);   // typing a number keeps the panel above the keyboard
  const dragDismiss = useDragDismiss(rootRef, onHome || onClose, onHome ? 'x' : 'y');

  const [view, setView] = useState(startOn);                    // 'entry' | 'history'
  const fromPage = startOn === 'history';
  const [taken, setTaken] = useState([]);                       // readings already added
  const [cur, setCur] = useState(() => startingReading(records)); // the one on the steppers
  const set = (field) => (v) => setCur((c) => ({ ...c, [field]: v }));
  // The day the reading is for: today unless picked on the week strip, then that day at this time.
  const [day, setDay] = useState(() => new Date());
  const isToday = sameDay(day, new Date());

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const all = [...taken, cur];
  const avg = averageReadings(all);
  const cat = bpCategory(avg);
  const canAdd = all.length < MAX_READINGS;
  const shown = `${avg.sys}/${avg.dia}`;

  const addAnother = () => {
    // The next cuff reading is usually close to this one, so the steppers keep its numbers.
    setTaken((t) => [...t, cur]);
    haptic('light');
  };
  const removeTaken = (i) => setTaken((t) => t.filter((_, j) => j !== i));
  const save = () => {
    const now = new Date();
    const at = isToday ? now : new Date(day.getFullYear(), day.getMonth(), day.getDate(), now.getHours(), now.getMinutes(), now.getSeconds());
    onSave({ sys: avg.sys, dia: avg.dia, pulse: avg.pulse, readings: all }, at);
    if (!fromPage) { onClose(); return; }
    setTaken([]);
    setCur({ sys: avg.sys, dia: avg.dia, pulse: avg.pulse ?? cur.pulse });
    setView('history');
  };
  const back = view === 'history' ? (fromPage ? null : 'entry') : (fromPage ? 'history' : null);

  const sub = taken.length
    ? `Reading ${all.length} of up to ${MAX_READINGS}`
    : !isToday ? `For ${day.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}`
    : (lastLine(records) || 'Your first reading');

  return (
    <div className="u-screen bp" ref={rootRef} role="dialog" aria-label="Blood pressure">
      <div className="bp-in">
        {onHome && <NavBar className="clear" back={onHome} backLabel={backLabel} title="Blood pressure" />}
        {onHome ? (
          <div className="bp-head phone"><div><small>{view === 'history' ? 'All readings' : sub}</small></div></div>
        ) : (
        <div className="bp-head ui-drag" {...dragDismiss}>
          {back && (
            <button type="button" className="u-icon" aria-label={back === 'entry' ? 'Back to new reading' : 'Back to all readings'} onClick={() => { setView(back); setTaken([]); }}>
              <svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6" /></svg>
            </button>
          )}
          <div>
            <h2>Blood pressure</h2>
            <small>{view === 'history' ? 'All readings' : sub}</small>
          </div>
          <CloseButton label="Close blood pressure" onClick={onClose} />
        </div>
        )}

        {view === 'history' ? (
          <div className="bp-body hist">
            <BloodPressureHistory records={records} onDelete={onDelete} />
            <button type="button" className="u-fab bp-fab" aria-label="Add a reading" onClick={() => setView('entry')}>
              <svg viewBox="0 0 24 24"><path d="M12 6v12M6 12h12" /></svg>
            </button>
          </div>
        ) : (
        <div className="bp-body">
          {taken.map((r, i) => (
            <div className="bp-taken" key={i}>
              <span className="bp-n">{i + 1}</span>
              <span><b>{r.sys}/{r.dia}</b> · pulse {r.pulse}</span>
              <button type="button" aria-label={`Remove reading ${i + 1}`} onClick={() => removeTaken(i)}>
                <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </div>
          ))}

          <div className={`bp-card${taken.length ? ' on' : ''}`}>
            <Stepper field="sys" label="SYS" value={cur.sys} onChange={set('sys')} />
            <hr />
            <Stepper field="dia" label="DIA" value={cur.dia} onChange={set('dia')} />
            <Stepper field="pulse" label="Pulse" value={cur.pulse} onChange={set('pulse')} small />
          </div>

          <div className="bp-sum">
            <span>{taken.length ? <>Average <b>{shown}</b></> : 'This reading'}</span>
            <span className={`bp-cat ${cat.id}`}><i />{cat.label}</span>
          </div>

          {canAdd && (
            <button type="button" className="u-btn wide bp-add" onClick={addAnother}>
              <svg viewBox="0 0 24 24"><path d="M12 6v12M6 12h12" /></svg>
              {taken.length ? 'Add second reading' : 'Add reading'}
            </button>
          )}
          <button type="button" className="u-btn primary wide big bp-save" onClick={save}>
            {taken.length ? `Save average ${shown}` : `Save ${shown}`}
          </button>
          {!fromPage && !onHome && <button type="button" className="u-btn ghost" onClick={() => setView('history')}>All readings</button>}
        </div>
        )}
        {onHome && (
          <div className="bp-foot">
            <DayBar
              selectedDate={day}
              onSelect={(d) => { setDay(d); setView('entry'); setTaken([]); }}
              status={(d) => bpDayStatus(records, d)}
              onSwitch={() => { setView(view === 'history' ? 'entry' : 'history'); setTaken([]); }}
              switchLabel={view === 'history' ? 'New reading' : 'All readings'}
            />
          </div>
        )}
      </div>
    </div>
  );
}
