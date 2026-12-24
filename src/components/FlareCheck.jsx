import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { unusualLabel } from '../utils/flareCheck';
import './flareCheck.css';

// The flare pop-up: on Tracking and at the end of a check-in when the day looks like a flare (it
// matches the person's learned pattern, or several items are well above usual), from Home's Flare
// button (`manual`; the first time it says what the button does), and as "Still flaring?" during a
// flare (`still` = the day it started). Words kept to a minimum: Nate wants as little to read as
// possible. "Not now" (or Escape, or a click outside) puts it off.
const INTRO_KEY = 'flareIntroSeen';
const seenIntro = () => { try { return !!localStorage.getItem(INTRO_KEY); } catch { return true; } };

export default function FlareCheck({ up = [], learned = false, isToday, onAnswer, onDismiss, manual = false, still = null, onPattern }) {
  const [step, setStep] = useState(manual ? (seenIntro() ? 'start' : 'intro') : still ? 'still' : 'ask'); // intro | start | still | ask | why
  const [causes, setCauses] = useState('');
  const names = up.slice(0, 3).map(unusualLabel).map((n, i) => (i ? n.toLowerCase() : n.replace(/^./, (c) => c.toUpperCase())));
  const joined = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] || '';
  const when = isToday ? 'today' : 'that day';
  const sinceLabel = still && new Date(`${still}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const startIntro = () => { try { localStorage.setItem(INTRO_KEY, '1'); } catch { /* private mode */ } setStep('why'); };
  const dismiss = () => { if (step === 'intro') { try { localStorage.setItem(INTRO_KEY, '1'); } catch { /* private mode */ } } onDismiss(); };

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); dismiss(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onDismiss, step]); // eslint-disable-line react-hooks/exhaustive-deps

  return createPortal(
    <div className="u-modal" onMouseDown={(e) => { if (e.target === e.currentTarget) dismiss(); }}>
      <div className="u-dialog fc" role="dialog" aria-modal="true" aria-label="Flare check">
        {step === 'intro' ? (
          <>
            <h3>Tap Flare when you feel one</h3>
            <p>Glimpse learns your pattern, then asks when a day looks like one.</p>
            <div className="u-acts">
              <button className="u-btn sm ghost" onClick={dismiss}>Not now</button>
              {onPattern && <button className="u-btn sm" onClick={() => { dismiss(); onPattern(); }}>Pattern</button>}
              <button className="u-btn sm primary" autoFocus onClick={startIntro}>I'm flaring</button>
            </div>
          </>
        ) : step === 'start' ? (
          <>
            <h3>Start a flare?</h3>
            <div className="u-acts">
              <button className="u-btn sm ghost" onClick={onDismiss}>Cancel</button>
              {onPattern && <button className="u-btn sm" onClick={onPattern}>Pattern</button>}
              <button className="u-btn sm primary" autoFocus onClick={() => setStep('why')}>Start</button>
            </div>
          </>
        ) : step === 'still' ? (
          <>
            <h3>Still flaring?</h3>
            <p>{`Since ${sinceLabel}.`}</p>
            <div className="u-acts">
              <button className="u-btn sm ghost" onClick={onDismiss}>Not now</button>
              <button className="u-btn sm" onClick={() => onAnswer({ ended: true })}>No</button>
              <button className="u-btn sm primary" autoFocus onClick={() => onAnswer({ still: true })}>Yes</button>
            </div>
          </>
        ) : step === 'ask' ? (
          <>
            <h3>{learned ? 'Looks like a flare' : 'A flare?'}</h3>
            {joined && <p>{learned ? `${joined} up ${when}.` : `${joined} well above usual.`}</p>}
            <div className="u-acts">
              <button className="u-btn sm ghost" onClick={onDismiss}>Not now</button>
              <button className="u-btn sm" onClick={() => onAnswer({ flare: false })}>No</button>
              <button className="u-btn sm primary" autoFocus onClick={() => setStep('why')}>Yes</button>
            </div>
          </>
        ) : (
          <>
            <h3>What might have caused it?</h3>
            <textarea className="u-input" autoFocus rows={3} value={causes} placeholder="Food, sleep, stress…" onChange={(e) => setCauses(e.target.value)}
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
