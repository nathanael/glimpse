// Remove on something that is on the plan asks what Nate means first. Running: Pause until a date
// (comes back on that day) or Stop it today (ends it on the plan, off the list, history kept).
// Not started yet: Delay start or Cancel it. Looks from ui.css.
import { useState } from 'react';
import { addDaysKey } from '../protocolPlan/plan';
import './protocolPlan.css';

const fmt = (key) => new Date(`${key}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

export default function PlanHideSheet({ name, todayKey, upcoming = false, onDelay, onStop, onCancelPlan, onCancel }) {
  const [delaying, setDelaying] = useState(false);
  const [date, setDate] = useState(addDaysKey(todayKey, 7));
  const tomorrow = addDaysKey(todayKey, 1);
  return (
    <div className="phs-wrap">
      <button type="button" className="u-scrim" aria-label="Cancel" onClick={onCancel} />
      <div className="u-sheet phs" role="dialog" aria-label={`Remove ${name}?`}>
        <h3 className="phs-t">{delaying ? (upcoming ? 'Start it on' : 'Pause until') : `Remove ${name}?`}</h3>
        {delaying ? (
          <div className="u-group phs-opts">
            {[[3, '3 days'], [7, '1 week'], [14, '2 weeks']].map(([n, label]) => (
              <button key={n} type="button" className="u-btn tint wide" onClick={() => onDelay(addDaysKey(todayKey, n))}>{fmt(addDaysKey(todayKey, n))}<small> · {label}</small></button>
            ))}
            <div className="phs-date">
              <input className="u-input" type="date" min={tomorrow} value={date} onChange={(e) => setDate(e.target.value)} aria-label={upcoming ? 'Start it on' : 'Pause until'} />
              <button type="button" className="u-btn" disabled={!date || date < tomorrow} onClick={() => onDelay(date)}>{upcoming ? 'Delay' : 'Pause'}</button>
            </div>
            <button type="button" className="u-btn ghost wide" onClick={() => setDelaying(false)}>Back</button>
          </div>
        ) : (
          <div className="u-group phs-opts">
            <button type="button" className="u-btn wide" onClick={() => setDelaying(true)}>{upcoming ? 'Delay start' : 'Pause until…'}</button>
            {upcoming && onCancelPlan
              ? <button type="button" className="u-btn danger wide" onClick={onCancelPlan}>Cancel it</button>
              : <button type="button" className="u-btn danger wide" onClick={onStop}>Stop it today</button>}
            <button type="button" className="u-btn ghost wide" onClick={onCancel}>Cancel</button>
          </div>
        )}
      </div>
    </div>
  );
}
