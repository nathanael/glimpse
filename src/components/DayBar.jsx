// The one bottom bar every screen shares, always in the same place: Home on the left, the day
// with ‹ › arrows in the middle (the same picker as Sleep, minified), and the switch on the right
// (Edit on Pills and Check-in, Done on the lists, ⇄ on Blood pressure). A screen without days or a switch keeps the slots empty, so Home and the
// switch never move.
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
  onHome,
  onSwitch,       // omit where there is nothing to switch to
  switchLabel,    // e.g. 'Advanced tracking'
  switchKind,     // 'edit': a pencil (Pills, Check-in open their list to edit); 'done': a violet Done
                  // button (the list goes back); otherwise the ⇄ switch (Blood pressure)
}) {
  const day = selectedDate ? startOfDay(selectedDate) : null;
  const isToday = day && day.getTime() >= startOfDay(new Date()).getTime();
  const shift = (n) => { const d = new Date(day); d.setDate(d.getDate() + n); onSelect(d); };
  const when = day ? dayLabel(day) : null;

  return (
    <div className="db">
      <button type="button" className="db-ib" aria-label="Home" onClick={onHome}>
        <svg viewBox="0 0 24 24"><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" /></svg>
      </button>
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
      {switchKind === 'done' && onSwitch ? (
        <button type="button" className="u-btn primary db-done" aria-label={switchLabel} onClick={onSwitch}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
          Done
        </button>
      ) : (
        <button
          type="button"
          className={`db-ib sw${onSwitch ? '' : ' off'}`}
          aria-label={switchLabel}
          aria-hidden={onSwitch ? undefined : 'true'}
          tabIndex={onSwitch ? undefined : -1}
          onClick={onSwitch}
        >
          {switchKind === 'edit'
            ? <svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></svg>
            : <svg viewBox="0 0 24 24"><path d="M4 8h14l-4-4M20 16H6l4 4" /></svg>}
        </button>
      )}
    </div>
  );
}
