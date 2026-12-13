import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { signalOf, unusualLabel } from '../utils/flareCheck';
import './flareCheck.css';

// A pop-up on Tracking and at the end of a check-in when low mood, two flare signals (irritability,
// low mood, brain fog) or several other symptoms are clearly above normal for the day. One question, then one
// optional line of free text. "Not now" (or Escape, or a click outside) puts it off until the app
// is next opened.
// `manual` (Home's "Start flare"): first says what starting a flare means, then asks what contributed.
// `still` (a check-in during a flare: the date it started): "Still flaring?" Yes → onAnswer({ still: true }),
// No → onAnswer({ ended: true }).
export default function FlareCheck({ up = [], signals = [], isToday, onAnswer, onDismiss, manual = false, still = null }) {
  const [step, setStep] = useState(manual ? 'intro' : still ? 'still' : 'ask'); // intro | still | ask | why
  const [causes, setCauses] = useState('');
  const when = isToday ? 'today' : 'on this day';
  const joined = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0] || '');
  const others = up.filter((s) => !signalOf(s)).map(unusualLabel);
  const cap = (xs) => (xs.length > 4 ? `${xs.slice(0, 4).join(', ')} and ${xs.length - 4} more` : xs.join(', '));
  const shownUp = cap(up.map(unusualLabel));
  const shownOthers = others.length > 4 ? `${others.slice(0, 4).join(', ')} and ${others.length - 4} more` : others.join(', ');
  const lead = signals.length
    ? `${joined(signals).replace(/^./, (c) => c.toUpperCase())} ${when}.`
    : `${others.length} symptoms are well above your normal ${when}.`;
  const sinceLabel = still && new Date(`${still}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onDismiss(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onDismiss]);

  return createPortal(
    <div className="u-modal" onMouseDown={(e) => { if (e.target === e.currentTarget) onDismiss(); }}>
      <div className="u-dialog fc" role="dialog" aria-modal="true" aria-label="Flare check">
        {step === 'intro' ? (
          <>
            <h3>Start a flare?</h3>
            <p>This marks you as in a flare from today. Home shows "Currently flaring" until you tap End, and the flare is saved in today's note, so your flare days show up in your history and exports.</p>
            <div className="u-acts">
              <button className="u-btn sm ghost" onClick={onDismiss}>Cancel</button>
              <button className="u-btn sm primary" autoFocus onClick={() => setStep('why')}>Start flare</button>
            </div>
          </>
        ) : step === 'still' ? (
          <>
            <h3>Still flaring?</h3>
            <p>{`You've been in a flare since ${sinceLabel}.`}{up.length ? ` Unusual for you ${when}: ${shownUp}.` : ''}</p>
            <div className="u-acts">
              <button className="u-btn sm ghost" onClick={onDismiss}>Not now</button>
              <button className="u-btn sm" onClick={() => onAnswer({ ended: true })}>No</button>
              <button className="u-btn sm primary" autoFocus onClick={() => onAnswer({ still: true })}>Yes</button>
            </div>
          </>
        ) : step === 'ask' ? (
          <>
            <h3>Would you call this a flare?</h3>
            <p>{lead}{signals.length && others.length ? ` Also unusual for you: ${shownOthers}.` : ''}{!signals.length ? ` ${shownOthers.replace(/^./, (c) => c.toUpperCase())}.` : ''}</p>
            <div className="u-acts">
              <button className="u-btn sm ghost" onClick={onDismiss}>Not now</button>
              <button className="u-btn sm" onClick={() => onAnswer({ flare: false })}>No</button>
              <button className="u-btn sm primary" autoFocus onClick={() => setStep('why')}>Yes</button>
            </div>
          </>
        ) : (
          <>
            <h3>What do you think contributed?</h3>
            <textarea className="u-input" autoFocus rows={3} value={causes} placeholder="Food, sleep, stress, a new supplement, something you stopped…" onChange={(e) => setCauses(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) onAnswer({ flare: true, causes }); if (e.key !== 'Escape') e.stopPropagation(); }} />
            <div className="u-acts">
              <button className="u-btn sm ghost" onClick={() => onAnswer({ flare: true, causes: '' })}>Skip</button>
              <button className="u-btn sm primary" onClick={() => onAnswer({ flare: true, causes })}>Save</button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
