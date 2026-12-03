import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import './flareCheck.css';

// A pop-up on Tracking when several symptoms are above normal for the day. One question, then one
// optional line of free text. "Not now" (or Escape, or a click outside) puts it off until the app
// is next opened.
// `manual` (Home's "Start flare"): first says what starting a flare means, then asks what contributed.
export default function FlareCheck({ up, isToday, onAnswer, onDismiss, manual = false }) {
  const [step, setStep] = useState(manual ? 'intro' : 'ask'); // intro | ask | why
  const [causes, setCauses] = useState('');
  const list = up.map((s) => s.name);
  const shown = list.length > 4 ? `${list.slice(0, 4).join(', ')} and ${list.length - 4} more` : list.join(', ');

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onDismiss(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onDismiss]);

  return createPortal(
    <div className="fc-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onDismiss(); }}>
      <div className="fc" role="dialog" aria-modal="true" aria-label="Flare check">
        {step === 'intro' ? (
          <>
            <h3>Start a flare?</h3>
            <p>This marks you as in a flare from today. Home shows "Currently flaring" until you tap End, and the flare is saved in today's note, so your flare days show up in your history and exports.</p>
            <div className="fc-acts">
              <button className="fc-btn ghost" onClick={onDismiss}>Cancel</button>
              <button className="fc-btn primary" autoFocus onClick={() => setStep('why')}>Start flare</button>
            </div>
          </>
        ) : step === 'ask' ? (
          <>
            <h3>Would you call this a flare?</h3>
            <p>{up.length} symptoms are above your normal {isToday ? 'today' : 'on this day'}: {shown}.</p>
            <div className="fc-acts">
              <button className="fc-btn ghost" onClick={onDismiss}>Not now</button>
              <button className="fc-btn" onClick={() => onAnswer({ flare: false })}>No</button>
              <button className="fc-btn primary" autoFocus onClick={() => setStep('why')}>Yes</button>
            </div>
          </>
        ) : (
          <>
            <h3>What do you think contributed?</h3>
            <textarea autoFocus rows={3} value={causes} placeholder="Food, sleep, stress, a new supplement, something you stopped…" onChange={(e) => setCauses(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) onAnswer({ flare: true, causes }); if (e.key !== 'Escape') e.stopPropagation(); }} />
            <div className="fc-acts">
              <button className="fc-btn ghost" onClick={() => onAnswer({ flare: true, causes: '' })}>Skip</button>
              <button className="fc-btn primary" onClick={() => onAnswer({ flare: true, causes })}>Save</button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
