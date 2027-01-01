import { useRef, useEffect, useState } from 'react';
import { getDateKey, noteText } from '../utils/helpers';
import { solar } from './solarIcons';
import './noteModal.css';
import { CloseButton, useDragDismiss } from './overlay';

// Write a note as a { text } record, or delete the key when the text is empty.
// The sync engine stamps `_t`; the app never sets it. Deleting an empty note
// propagates via the sync delete path (matches prior empty-note behavior).
function writeNote(setDailyNotes, dateKey, value) {
  const trimmed = (value || '').trim();
  setDailyNotes(prev => {
    if (!trimmed) {
      if (!(dateKey in prev)) return prev;
      const { [dateKey]: _omit, ...rest } = prev;
      return rest;
    }
    return { ...prev, [dateKey]: { text: trimmed } };
  });
}

const AI_KIND_LABELS = {
  observation: 'AI observation',
  treatment_response: 'AI · treatment response',
  hypothesis: 'AI hypothesis',
  patient_report: 'You said',
};

// Notes the Glimpse Health MCP saved for this day, oldest first. Read-only here.
function aiNotesFor(aiNotes, dateKey) {
  if (!aiNotes || typeof aiNotes !== 'object') return [];
  return Object.entries(aiNotes)
    .filter(([key, n]) => key.startsWith(`${dateKey}-ai-`) && n && typeof n.text === 'string')
    .map(([key, n]) => ({
      key, text: n.text, kind: n.kind, origin: n.origin,
      time: n.createdAt ? new Date(n.createdAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '',
      at: n.createdAt || '',
    }))
    .sort((a, b) => a.at.localeCompare(b.at));
}

const dayMs = 86400000;
const shift = (date, days) => { const d = new Date(date); d.setDate(d.getDate() + days); return d; };
// "2026-12-31" -> that local day at noon (noon keeps it clear of DST edges)
export const keyDate = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const Chev = ({ d }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;

// Notes: a side panel on desktop, a bottom sheet on mobile. ‹ › step through the days and the date
// opens a calendar, so any day's note can be written or changed; the list button opens every note.
export default function NoteModal({
  selectedDate,
  dailyNotes,
  setDailyNotes,
  aiNotes,
  onClose,
  isDesktop,
  onVoice, // mobile, today only: switch to a voice note
  onList,  // phone: open the list of every note
}) {
  const scrimRef = useRef(null);
  const panelRef = useRef(null);
  const dragDismiss = useDragDismiss(panelRef, onClose);
  const [date, setDate] = useState(selectedDate);
  const dateKey = getDateKey(date);
  const todayKey = getDateKey(new Date());
  const isToday = dateKey === todayKey;
  const yest = dateKey === getDateKey(new Date(Date.now() - dayMs));
  const longDate = date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const go = (d) => { if (getDateKey(d) <= todayKey) setDate(d); };

  // Mobile: iOS lays the keyboard over the page instead of shrinking it, and may pan the page to
  // show the caret. Pin the scrim to the visible part of the screen (the visual viewport) so the
  // sheet always fills what can be seen and its footer, with the Speak button, rests on the keys.
  useEffect(() => {
    const vv = window.visualViewport;
    const el = scrimRef.current;
    if (isDesktop || !vv || !el) return;
    const fit = () => {
      el.style.top = `${vv.offsetTop}px`;
      el.style.height = `${vv.height}px`;
      el.style.bottom = 'auto';
      // Keys up: the sheet ends at them, so the home-indicator padding would only leave a gap
      el.classList.toggle('kb', vv.height < window.screen.height * 0.75);
    };
    fit();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }, [isDesktop]);

  // pointerdown preventDefault keeps the note's field focused, so the keyboard stays up
  const keep = (e) => e.preventDefault();

  return (
    <div ref={scrimRef} className={`nm-scrim ${isDesktop ? 'desk' : 'mob'}`} onClick={onClose}>
      <section ref={panelRef} className="nm-panel" role="dialog" aria-modal="true" aria-label={`Notes for ${longDate}`} onClick={(e) => e.stopPropagation()}>
        {!isDesktop && <div className="nm-grabber" aria-hidden="true" />}
        <header className={`nm-head${isDesktop ? '' : ' ui-drag'}`} {...(isDesktop ? {} : dragDismiss)}>
          <button type="button" className="nm-ar" aria-label="Day before" onPointerDown={keep} onClick={() => go(shift(date, -1))}><Chev d="M15 5l-7 7 7 7" /></button>
          <label className="nm-day">
            <span className="nm-title">{isToday ? 'Today' : yest ? 'Yesterday' : date.toLocaleDateString(undefined, { weekday: 'long' })}</span>
            <span className="nm-sub">{isToday || yest ? longDate : date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', ...(date.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })}</span>
            <input type="date" aria-label="Pick a day" value={dateKey} max={todayKey}
              onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* opens natively */ } }}
              onChange={(e) => e.target.value && go(keyDate(e.target.value))} />
          </label>
          <button type="button" className="nm-ar" aria-label="Day after" disabled={isToday} onPointerDown={keep} onClick={() => go(shift(date, 1))}><Chev d="M9 5l7 7-7 7" /></button>
          {onList && (
            <button type="button" className="nm-ar nm-list" aria-label="All notes" onClick={onList}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" /></svg>
            </button>
          )}
          <CloseButton label="Close notes" onClick={onClose} />
        </header>
        <NoteEditor key={dateKey} dateKey={dateKey} isToday={isToday} dailyNotes={dailyNotes} setDailyNotes={setDailyNotes}
          aiNotes={aiNotes} onClose={onClose} isDesktop={isDesktop} onVoice={onVoice} />
      </section>
    </div>
  );
}

// One day's text, its ChatGPT notes and the footer. Keyed by day, so stepping to another day saves
// this one (on unmount) and starts fresh.
function NoteEditor({ dateKey, isToday, dailyNotes, setDailyNotes, aiNotes, onClose, isDesktop, onVoice }) {
  const textareaRef = useRef(null);
  const saved = noteText(dailyNotes[dateKey]);

  // Local state for immediate input response
  const [localNote, setLocalNote] = useState(saved);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const len = el.value.length;
    el.setSelectionRange(len, len);
  }, []);

  // Phone: the check mark iOS shows above the keyboard only blurs the field, with no event of its
  // own. A blur that no tap on the page caused (and not the app going to the background) is that
  // check mark, so it closes the note. Taps on Speak, the close button or the sheet don't count.
  const lastDown = useRef(0);
  useEffect(() => {
    if (isDesktop) return undefined;
    const down = () => { lastDown.current = Date.now(); };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('touchstart', down, true);
    return () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('touchstart', down, true); };
  }, [isDesktop]);
  const onBlur = () => {
    if (isDesktop) return;
    setTimeout(() => {
      if (!textareaRef.current) return;   // stepped to another day: this field is gone
      if (document.hidden || !document.hasFocus()) return;
      if (Date.now() - lastDown.current < 600) return;
      if (document.activeElement === textareaRef.current) return;
      onClose();
    }, 120);
  };

  // Track the latest note value for saving on unmount
  const localNoteRef = useRef(localNote);
  localNoteRef.current = localNote;

  // Debounced sync to parent state
  useEffect(() => {
    const timer = setTimeout(() => {
      if (localNote.trim() !== noteText(dailyNotes[dateKey]).trim()) {
        writeNote(setDailyNotes, dateKey, localNote);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [localNote, dateKey, dailyNotes, setDailyNotes]);

  // Save immediately on unmount (in case debounce hasn't fired yet). Only when it was changed here,
  // so closing never rewrites a note that was deleted elsewhere meanwhile.
  useEffect(() => {
    return () => {
      if (localNoteRef.current !== saved) writeNote(setDailyNotes, dateKey, localNoteRef.current);
    };
  }, [dateKey, setDailyNotes]); // eslint-disable-line react-hooks/exhaustive-deps

  const pending = localNote.trim() !== saved.trim();
  const words = localNote.trim() ? localNote.trim().split(/\s+/).length : 0;
  const notesFromChat = aiNotesFor(aiNotes, dateKey);

  return (
    <>
        <textarea
          ref={textareaRef}
          className="nm-text"
          value={localNote}
          onChange={(e) => setLocalNote(e.target.value)}
          onBlur={onBlur}
          placeholder="How was the day? Food, sleep, stress, activity, anything that might matter…"
          enterKeyHint="enter"
        />
        {notesFromChat.length > 0 && (
          <div className="nm-ai" aria-label="Notes from ChatGPT">
            {notesFromChat.map((n) => (
              <article key={n.key} className="nm-ai-note">
                <div className="nm-ai-label">
                  <span className={n.origin === 'patient_reported' ? 'you' : 'ai'}>{AI_KIND_LABELS[n.kind] || 'AI note'}</span>
                  <span>via ChatGPT{n.time ? ` · ${n.time}` : ''}</span>
                </div>
                <p>{n.text}</p>
              </article>
            ))}
          </div>
        )}
        <footer className="nm-foot">
          <span className={`nm-status ${pending ? 'pending' : ''}`}>
            <i />{pending ? 'Saving…' : localNote.trim() ? 'Saved' : 'Nothing written yet'}
          </span>
          <span>
            {words ? `${words} word${words === 1 ? '' : 's'}` : ''}{isDesktop && <kbd>Esc</kbd>}
            {onVoice && isToday && (
              // preventDefault on pointerdown keeps the textarea focused, so the keyboard doesn't drop first
              <button type="button" className="u-btn primary pill nm-voice" aria-label="Speak instead" onPointerDown={(e) => e.preventDefault()} onClick={onVoice}>
                <svg viewBox="0 0 24 24">{solar.mic}</svg>Speak
              </button>
            )}
          </span>
        </footer>
    </>
  );
}
