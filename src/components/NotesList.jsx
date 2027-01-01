// Phone Notes page: every day's note, newest first. Search, tap a day to open its note, + to write
// one for any date (a calendar), swipe a row to delete it (App's toast offers Undo).
import { useRef, useState } from 'react';
import { useRiseIn, useDragDismiss } from './overlay';
import NavBar from './NavBar';
import SwipeRow from './SwipeRow';
import { getDateKey } from '../utils/helpers';
import { noteRows } from '../utils/dayNotes';
import './notesList.css';

const keyDate = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d, 12); };

export default function NotesList({ dailyNotes, onOpen, onDelete, onClose, backLabel = 'Home' }) {
  const rootRef = useRef(null);
  useRiseIn(rootRef);
  const drag = useDragDismiss(rootRef, onClose, 'x');
  const [query, setQuery] = useState('');
  const groups = noteRows(dailyNotes, query);
  const todayKey = getDateKey(new Date());
  const any = Object.keys(dailyNotes || {}).length > 0;

  return (
    <div className="u-screen nl" ref={rootRef} role="dialog" aria-label="Notes">
      <NavBar className="nl-top" {...drag} back={onClose} backLabel={backLabel} title="Notes" />
      <div className="nl-body">
        {any && (
          <label className="u-input nl-search">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            <input type="search" placeholder="Search notes" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        )}
        {groups.length === 0 && <p className="u-empty">{query ? 'No notes match.' : 'No notes yet.'}</p>}
        {groups.map((g) => (
          <div key={g.name} className="u-list">
            <span className="u-sec">{g.name}</span>
            {g.rows.map((r) => (
              <SwipeRow key={r.key} actions={[{ label: 'Delete', tone: 'danger', onClick: () => onDelete(r.key) }]}>
                <button type="button" className="u-row tap nl-row" onClick={() => onOpen(keyDate(r.key))}>
                  <span className="u-t">
                    <b>{r.label}{r.flare && <span className="nl-flare">Flare</span>}</b>
                    <small>{r.line}</small>
                  </span>
                </button>
              </SwipeRow>
            ))}
          </div>
        ))}
      </div>
      <label className="u-fab nl-add" aria-label="Note for another day">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        <input type="date" max={todayKey} value=""
          onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* opens natively */ } }}
          onChange={(e) => e.target.value && onOpen(keyDate(e.target.value))} />
      </label>
    </div>
  );
}
