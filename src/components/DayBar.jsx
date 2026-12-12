// The bottom bar the day screens share: the day with ‹ › arrows (the same picker as Sleep,
// minified), and the switch on the right (Edit on Pills and Check-in, ⇄ on Blood pressure).
// Home and Done left it in v6.93.0: every page has a "‹ Home" back link at the top (NavBar).
import { getDateKey } from '../utils/helpers';
import './dayBar.css';

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const DAY_MS = 86400000;

function dayLabel(d) {
  const diff = Math.round((startOfDay(new Date()) - startOfDay(d)) / DAY_MS);
  if (diff === 0) return { label: 'Today', sub: d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) };
  if (diff === 1) return { label: 'Yesterday', sub: d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) };
  return { label: d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }), sub: `${diff} days ago` };
}

export default function DayBar({
  selectedDate,   // omit for a screen without days (Progress)
  onSelect,       // (date)
  onSwitch,       // omit where there is nothing to switch to
  switchLabel,    // e.g. 'Advanced tracking'
  switchKind,     // 'edit': a pencil (Pills, Check-in open their list to edit); otherwise the ⇄ switch (Blood pressure)
}) {
  const day = selectedDate ? startOfDay(selectedDate) : null;
  const isToday = day && day.getTime() >= startOfDay(new Date()).getTime();
  const shift = (n) => { const d = new Date(day); d.setDate(d.getDate() + n); onSelect(d); };
  const when = day ? dayLabel(day) : null;

  return (
    <div className="db">
      <div className="db-sl">
        {day && (
          <nav className="db-nav" aria-label="Day">
            <button type="button" className="db-arr" aria-label="Previous day" onClick={() => shift(-1)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
            </button>
            <div className="db-date" aria-live="polite" key={getDateKey(day)}>
              <b>{when.label}</b>
              <small>{when.sub}</small>
            </div>
            <button type="button" className="db-arr" aria-label="Next day" disabled={isToday} onClick={() => shift(1)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
            </button>
          </nav>
        )}
      </div>
      {onSwitch && (
        <button type="button" className="db-ib sw" aria-label={switchLabel} onClick={onSwitch}>
          {switchKind === 'edit'
            ? <svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></svg>
            : <svg viewBox="0 0 24 24"><path d="M4 8h14l-4-4M20 16H6l4 4" /></svg>}
        </button>
      )}
    </div>
  );
}
