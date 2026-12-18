// Hide on something that is on the plan: hiding would keep it off for good while the plan still says
// it's running, so it asks first. Delay start moves the plan start (it comes back by itself on that
// day); Stop it ends it on the plan today and takes it off the list. Looks from ui.css.
import { useState } from 'react';
import { addDaysKey } from '../protocolPlan/plan';
import './protocolPlan.css';

const fmt = (key) => new Date(`${key}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

export default function PlanHideSheet({ name, todayKey, onDelay, onStop, onCancel }) {
  const [delaying, setDelaying] = useState(false);
  const [date, setDate] = useState(addDaysKey(todayKey, 7));
  const tomorrow = addDaysKey(todayKey, 1);
  return (
    <div className="phs-wrap">
      <button type="button" className="u-scrim" aria-label="Cancel" onClick={onCancel} />
      <div className="u-sheet phs" role="dialog" aria-label={`${name} is on your plan`}>
        <h3 className="phs-t">{name} is on your plan</h3>
        <p className="phs-p">Hiding keeps it off for good. Delay its start instead and it comes back by itself, or stop it on the plan.</p>
        {delaying ? (
          <div className="u-group phs-opts">
            {[[3, '3 days'], [7, '1 week'], [14, '2 weeks']].map(([n, label]) => (
              <button key={n} type="button" className="u-btn tint wide" onClick={() => onDelay(addDaysKey(todayKey, n))}>{label}<small> · back {fmt(addDaysKey(todayKey, n))}</small></button>
            ))}
            <div className="phs-date">
              <input className="u-input" type="date" min={tomorrow} value={date} onChange={(e) => setDate(e.target.value)} aria-label="Start again on" />
              <button type="button" className="u-btn" disabled={!date || date < tomorrow} onClick={() => onDelay(date)}>Delay</button>
            </div>
            <button type="button" className="u-btn ghost wide" onClick={() => setDelaying(false)}>Back</button>
          </div>
        ) : (
          <div className="u-group phs-opts">
            <button type="button" className="u-btn wide" onClick={() => setDelaying(true)}>Delay start</button>
            <button type="button" className="u-btn danger wide" onClick={onStop}>Stop it</button>
            <button type="button" className="u-btn ghost wide" onClick={onCancel}>Cancel</button>
          </div>
        )}
      </div>
    </div>
  );
}
