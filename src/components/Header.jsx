import './desktopNav.css';
import './mobileNav.css';
import { formatDate } from '../utils/helpers';
import NavBar from './NavBar';


// Mobile top bar: on the lists, a violet "Edit ..." bar with a pencil, so the page reads as editing
// your list (the day is in the bottom bar); elsewhere the day on the left (tap for the calendar),
// or the Insights view switch; the ⋯ menu on the right.
// Row two is filled by the active list: progress left, its one primary action right.
export default function Header({
  selectedDate,
  changeDate,
  canGoForward,
  setShowCalendar,
  setCalendarMonth,
  showInsights,
  slotRef,
  onMore,      // the ⋯ menu (Settings, Copy for AI, Clear day, Edit list…)
  moreOn,
  editTitle,   // 'Edit supplements', 'Edit symptoms'…: the list pages show this instead of the day
  onBack,      // phone: the "‹ Home" back link (lists go back where they were opened from)
  backLabel,
}) {
  const isToday = selectedDate.toDateString() === new Date().toDateString();

  const more = onMore && (
    <button type="button" className={`mn-hmore${moreOn ? ' on' : ''}`} aria-label="More actions" aria-haspopup="menu" onClick={onMore}>
      <svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>
    </button>
  );

  // The lists and Progress: iOS-style bar, "‹ Home" (or Check-in / Pills / Manage) left, page name centered
  if (onBack && (editTitle || showInsights)) {
    return (
      <div className={`mn-top nav${editTitle ? ' edit' : ''}`}>
        <NavBar back={onBack} backLabel={backLabel} title={editTitle || 'Progress'}>
          {showInsights && <div className="dn-slot" ref={slotRef} />}
          {more}
        </NavBar>
        {!showInsights && <div className="mn-r2 dn-slot" ref={slotRef} />}
      </div>
    );
  }

  return (
    <div className={`mn-top${editTitle ? ' edit' : ''}`}>
      <div className="mn-r1">
        {editTitle ? (
          <>
            <svg className="mn-pen" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></svg>
            <h2 className="mn-title">{editTitle}</h2>
          </>
        ) : showInsights ? (
          <div className="dn-slot" ref={slotRef} />
        ) : (
          <>
            <button
              className="mn-date"
              onClick={() => {
                setCalendarMonth(new Date(selectedDate));
                setShowCalendar(true);
              }}
            >
              {formatDate(selectedDate)}
              {isToday && <small>{selectedDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</small>}
            </button>
            <span className="u-push" />
          </>
        )}
        {more}
      </div>
      {!showInsights && <div className="mn-r2 dn-slot" ref={slotRef} />}
    </div>
  );
}
