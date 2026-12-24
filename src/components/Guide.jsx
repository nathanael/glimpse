// The first-week guide (utils/guide.js): Welcome on first open, the Getting started card that
// stands in for Home's numbers while they'd only show dashes, and GuideTip, one line the first
// time a screen opens. Looks come from ui.css; guide.css only places them.

import { useEffect, useState } from 'react';
import { solar } from './solarIcons';
import { loadGuide, guideActive, tipSeen, markTip, guideDay, GUIDE_DAYS } from '../utils/guide';
import './guide.css';

const Check = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>;
const Chev = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>;
const Icon = ({ name }) => <svg viewBox="0 0 24 24" aria-hidden="true">{solar[name]}</svg>;

// Re-reads the stored guide whenever any part of the app changes it
export function useGuide() {
  const [state, setState] = useState(loadGuide);
  useEffect(() => {
    const on = () => setState(loadGuide());
    window.addEventListener('glimpse-guide', on);
    return () => window.removeEventListener('glimpse-guide', on);
  }, []);
  return state;
}

// ---- Welcome: what Glimpse is, what to track, when to check in; then Home ----
const PICKS = [
  { id: 'symptoms', icon: 'duoCheckin', tone: 'rose', title: 'Symptoms', sub: 'What bothers you, rated 0 to 5 in a quick check-in.' },
  { id: 'wellbeing', icon: 'duoSun', tone: 'sun', title: 'Wellbeing', sub: 'How you feel overall: energy, mood, connection.' },
  { id: 'supplements', icon: 'duoPills', tone: 'pill', title: 'Supplements', sub: 'What you take. Tick them off in Pills.' },
  { id: 'habits', icon: 'duoHabits', tone: 'note', title: 'Habits', sub: 'Things you do, like exercise or an early night.' },
];

export function Welcome({ trackingMode, startPicks, onDone, onSignIn }) {
  const [page, setPage] = useState(0);
  const [mode, setMode] = useState(trackingMode || 'ampm');
  const [picks, setPicks] = useState(startPicks);
  const any = Object.values(picks).some(Boolean);
  // No check-in to time when only supplements are tracked
  const checksIn = picks.symptoms || picks.wellbeing || picks.habits;
  const last = checksIn ? 2 : 1;
  const next = () => {
    if (page < last) { setPage(page + 1); return; }
    onDone({ picks, mode });
  };
  return (
    <div className="u-screen gd-wel" role="dialog" aria-label="Welcome to Glimpse">
      <div className="gd-wel-body">
        {page === 0 && (
          <div className="gd-page">
            <div className="gd-mark"><Icon name="duoCheckin" /></div>
            <h1>Welcome to Glimpse</h1>
            <p className="gd-lead">A daily health log that shows you what&apos;s working.</p>
            <p>Each day you note how you feel and what you took or did. Over a few weeks, Glimpse lines them up so you can see what helps and what doesn&apos;t. A minute or two a day is enough.</p>
          </div>
        )}
        {page === 1 && (
          <div className="gd-page">
            <h1>What do you want to track?</h1>
            <p className="gd-lead">Pick what matters to you. You can add the rest any time in Manage.</p>
            <div className="u-list gd-how">
              {PICKS.map((k) => (
                <button key={k.id} type="button" aria-pressed={!!picks[k.id]} className={`u-row gd-pick${picks[k.id] ? ' on' : ''}`} onClick={() => setPicks({ ...picks, [k.id]: !picks[k.id] })}>
                  <i className={`gd-ic ${k.tone}`}><Icon name={k.icon} /></i>
                  <span className="u-t"><b>{k.title}</b><small>{k.sub}</small></span>
                  <i className="u-check"><Check /></i>
                </button>
              ))}
            </div>
          </div>
        )}
        {page === 2 && (
          <div className="gd-page">
            <h1>When will you check in?</h1>
            <p className="gd-lead">You can change this later in Settings.</p>
            <div className="u-list gd-how">
              <button type="button" className={`u-row gd-pick${mode === 'ampm' ? ' sel on' : ''}`} onClick={() => setMode('ampm')}>
                <i className="gd-ic sun"><Icon name="duoSun" /></i>
                <span className="u-t"><b>Morning and evening</b><small>Best when symptoms change through the day.</small></span>
                <i className="u-radio" />
              </button>
              <button type="button" className={`u-row gd-pick${mode === 'simple' ? ' sel on' : ''}`} onClick={() => setMode('simple')}>
                <i className="gd-ic pill"><Icon name="duoCheckin" /></i>
                <span className="u-t"><b>Once a day</b><small>Quicker. One check-in covers the whole day.</small></span>
                <i className="u-radio" />
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="gd-wel-foot">
        <div className="gd-dots" aria-hidden="true">{Array.from({ length: last + 1 }, (_, i) => <i key={i} className={i === page ? 'on' : ''} />)}</div>
        <button type="button" className="u-btn primary big wide" disabled={page === 1 && !any} onClick={next}>{page < last ? 'Next' : 'Get started'}</button>
        {page === 0
          ? <button type="button" className="u-btn link" onClick={onSignIn}>I already use Glimpse · Sign in</button>
          : <button type="button" className="u-btn link" onClick={() => setPage(page - 1)}>Back</button>}
      </div>
    </div>
  );
}

// ---- Getting started: Home's top while the guide runs ----
// steps: [{ id, title, sub, done, onClick }]
export function GuideCard({ state, steps, onHide }) {
  const done = steps.filter((s) => s.done).length;
  const all = done === steps.length;
  const day = Math.min(GUIDE_DAYS, guideDay(state) + 1);
  return (
    <section className="gd-card" aria-label="Getting started">
      <div className="gd-card-top">
        <div>
          <span className="hm-lbl">Getting started · day {day} of {GUIDE_DAYS}</span>
          <b className="gd-card-t">{all ? 'You\u2019re all set' : `${done} of ${steps.length} done`}</b>
        </div>
        <button type="button" className="u-btn link gd-hide" onClick={onHide}>Hide</button>
      </div>
      <div className="gd-prog"><i style={{ width: `${Math.round((done / steps.length) * 100)}%` }} /></div>
      <div className="u-list gd-steps">
        {steps.map((s) => (
          <button key={s.id} type="button" className={`u-row gd-step${s.done ? ' on' : ''}`} onClick={s.onClick}>
            <i className={`u-check${s.done ? '' : ' gd-off'}`}><Check /></i>
            <span className="u-t"><b>{s.title}</b><small>{s.sub}</small></span>
            <Chev />
          </button>
        ))}
      </div>
      <p className="gd-foot">{all
        ? 'Keep checking in. Your health score and chart take this spot once a few days are logged.'
        : 'Your health score and 30-day chart take this spot once you\u2019ve checked in for a few days.'}</p>
    </section>
  );
}

// ---- One tip, the first time a screen opens during the guide's week ----
export function GuideTip({ id, children, className = '' }) {
  const state = useGuide();
  const [gone, setGone] = useState(false);
  if (gone || !guideActive(state) || tipSeen(state, id)) return null;
  return (
    <div className={`gd-tip ${className}`} role="note">
      <span className="gd-tip-i" aria-hidden="true">i</span>
      <p>{children}</p>
      <button type="button" className="u-btn tint xs" onClick={() => { setGone(true); markTip(id); }}>Got it</button>
    </div>
  );
}
