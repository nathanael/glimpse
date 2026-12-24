// Sleep, opened from Home's Sleep tile: one Garmin night as a card (score ring, time asleep against
// need, stage bar), four vitals and the seven nights up to it, filling the screen. The date sits in a
// bar at the bottom with big arrows; swiping sideways or tapping a bar also moves between nights.
// Tapping any number (score, time asleep, a stage, a vital) swaps the 7-night columns to that
// number's last 7 nights; tapping it again, or the score, brings the sleep score back.
// The page is locked in place. Numbers come from utils/sleepNight.js.

import { useEffect, useMemo, useRef, useState } from 'react';
import { sortedNights, nightSummary, weekBars } from '../utils/sleepNight';
import { formatMinutes } from '../utils/homeStats';
import { haptic } from '../utils/helpers';
import { useRiseIn } from './overlay';
import NavBar from './NavBar';
import { useSleepResync } from '../hooks/useSleepResync';
import './sleepNight.css';

const RING_R = 49, RING_C = 2 * Math.PI * RING_R;

// The bottom bar's two lines: the night's date, and how long ago it was.
function nightDate(date) {
  const [y, m, d] = date.split('-').map(Number);
  const night = new Date(y, m - 1, d), now = new Date();
  const age = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - night) / 864e5);
  return {
    label: night.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }),
    ago: age <= 0 ? 'Last night' : age === 1 ? '2 nights ago' : `${age + 1} nights ago`,
  };
}

const weekday = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'narrow' });
};

function Hm({ minutes }) {
  if (minutes == null) return <>–</>;
  return <>{Math.floor(minutes / 60)}h {String(minutes % 60).padStart(2, '0')}<em>m</em></>;
}

// After a stage's time: ✓ inside Garmin's range, ▲ too much, ▼ too little, coloured by how far out.
const MARK = { in: '✓', up: '▲', down: '▼' };
const MARK_SAY = { in: 'in range', up: 'above range', down: 'below range' };
const Mark = ({ m }) => (m ? <em className={`sn-mark t-${m.tone}`} aria-label={MARK_SAY[m.dir]}>{MARK[m.dir]}</em> : null);

// Top right: re-pull the night on screen from Garmin (after fixing it in Garmin Connect, say).
const RESYNC_SAY = { updated: 'Updated', same: 'No changes', noanswer: 'No answer', failed: 'Sync failed' };

export default function SleepNight({ days, user, backLabel = 'Home', onClose }) {
  const nights = useMemo(() => sortedNights(days), [days]);
  const [index, setIndex] = useState(() => nights.length - 1);
  const [metric, setMetric] = useState('score');
  const rootRef = useRef(null);
  const swipe = useRef(null);
  useRiseIn(rootRef);

  // The page is locked in place: no scroll, rubber-band or drag. Sideways swipes still change night.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return undefined;
    const stop = (e) => e.preventDefault();
    el.addEventListener('touchmove', stop, { passive: false });
    return () => el.removeEventListener('touchmove', stop);
  }, []);

  // A new night arriving while open keeps the page on the latest one.
  const count = nights.length;
  const prevCount = useRef(count);
  useEffect(() => {
    if (count !== prevCount.current && index === prevCount.current - 1) setIndex(count - 1);
    prevCount.current = count;
  }, [count, index]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1));
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(count - 1, i + 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, count]);

  const night = nightSummary(nights, Math.min(index, count - 1));
  const go = (i) => {
    if (i < 0 || i >= count || i === index) return;
    haptic('light');
    setIndex(i);
  };

  const swipeHandlers = {
    onPointerDown: (e) => { swipe.current = { x: e.clientX, y: e.clientY }; },
    onPointerUp: (e) => {
      const s = swipe.current;
      swipe.current = null;
      if (!s) return;
      const dx = e.clientX - s.x, dy = e.clientY - s.y;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? index + 1 : index - 1);
    },
    onPointerCancel: () => { swipe.current = null; },
  };

  const pick = (key) => {
    haptic('light');
    setMetric((m) => (m === key || key === 'score' ? 'score' : key));
  };
  // Props for a tappable stat: marks the one whose history the columns show.
  const stat = (key, cls = '') => ({
    type: 'button', className: `${cls} sn-tap${metric === key && key !== 'score' ? ' sel' : ''}`.trim(),
    'aria-pressed': metric === key, onClick: () => pick(key),
  });
  const chart = night ? weekBars(night, metric) : null;

  const st = night?.stages;
  const when = night ? nightDate(night.date) : null;
  const resync = useSleepResync(user);
  const pct = night?.score != null ? Math.max(0, Math.min(1, night.score / 100)) : 0;

  return (
    <div className="sn" ref={rootRef} role="dialog" aria-label="Sleep">
      <div className="sn-in">
        <NavBar className="clear" back={onClose} backLabel={backLabel} title="Sleep">
          {night && resync.available && (
            <>
              {RESYNC_SAY[resync.phase] && <span className={`sn-sync-say t-${resync.phase}`} role="status">{RESYNC_SAY[resync.phase]}</span>}
              <button type="button" className={`u-icon sn-sync${resync.busy ? ' spin' : ''}`}
                aria-label={resync.busy ? 'Resyncing' : `Resync ${when.label} from Garmin`} disabled={resync.busy}
                onClick={() => { haptic('light'); resync.resync(night.date); }}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 4v4.5h-4.5" /></svg>
              </button>
            </>
          )}
        </NavBar>

        {!night ? (
          <div className="sn-empty">No Garmin nights have synced yet.</div>
        ) : (
          <div className="sn-body" {...swipeHandlers}>
            <section className="sn-hero" key={night.date}>
              <div className="sn-top">
                <button {...stat('score', 'sn-ring')} aria-label="Show sleep score, 7 nights">
                  <svg viewBox="0 0 112 112" aria-hidden="true">
                    <circle cx="56" cy="56" r={RING_R} className="track" />
                    {night.score != null && (
                      <circle cx="56" cy="56" r={RING_R} className="fill" strokeDasharray={`${RING_C * pct} ${RING_C}`} transform="rotate(-90 56 56)" />
                    )}
                  </svg>
                  <span><b>{night.score ?? '–'}</b><small>{night.score != null ? night.verdict : 'No score'}</small></span>
                </button>
                <button {...stat('asleep', 'sn-time')}>
                  <small>Time asleep</small>
                  <b><Hm minutes={night.asleep} /></b>
                  {night.need && <span className={`t-${night.need.tone}`}>{night.need.text}</span>}
                </button>
              </div>
              <div className="sn-stages" aria-hidden="true">
                <i className="deep" style={{ flex: st.deep }} />
                <i className="light" style={{ flex: st.light }} />
                <i className="rem" style={{ flex: st.rem }} />
                <i className="awake" style={{ flex: st.awake }} />
              </div>
              <div className="sn-legend">
                <button {...stat('deep')}><span>Deep</span><b>{formatMinutes(st.deep)}<Mark m={night.stageMarks.deep} /></b></button>
                <button {...stat('light')}><span>Light</span><b>{formatMinutes(st.light)}<Mark m={night.stageMarks.light} /></b></button>
                <button {...stat('rem')}><span>REM</span><b>{formatMinutes(st.rem)}<Mark m={night.stageMarks.rem} /></b></button>
                <button {...stat('awake')}><span>Awake</span><b>{st.awake < 60 ? `${st.awake}m` : formatMinutes(st.awake)}<Mark m={night.stageMarks.awake} /></b></button>
              </div>
            </section>

            {night.vitals.length > 0 && (
              <div className="sn-vitals">
                {night.vitals.map((v) => (
                  <button key={v.key} {...stat(v.key, 'sn-vital')}>
                    <span className="lbl"><i className={`dot t-${v.tone}`} />{v.label}</span>
                    <b>{v.value}{v.unit && <em>{v.unit === '%' ? '%' : ` ${v.unit}`}</em>}</b>
                    <small>{v.sub}</small>
                  </button>
                ))}
              </div>
            )}

            <div className="sn-week">
              <div className="sn-week-h"><span>{chart.label}, 7 nights</span>{chart.avg != null && <span>Avg {chart.avg}</span>}</div>
              <div className="sn-bars">
                {chart.bars.map((w) => (
                  <button key={w.date} type="button" disabled={w.index < 0}
                    className={w.date === night.date ? 'on' : ''}
                    aria-label={`${w.date}${w.text != null ? `, ${chart.label} ${w.text}` : w.index < 0 ? ', no data' : ', no value'}`}
                    aria-pressed={w.date === night.date}
                    onClick={() => go(w.index)}>
                    <b>
                      {w.text != null && <em>{w.text}</em>}
                      <i style={{ height: w.text != null ? `calc((100% - 18px) * ${w.height})` : '0' }} />
                    </b>
                    <span>{weekday(w.date)}</span>
                  </button>
                ))}
              </div>
            </div>

            <nav className="sn-nav" aria-label="Choose night">
              <button type="button" aria-label="Previous night" disabled={index <= 0} onClick={() => go(index - 1)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
              </button>
              <div className="sn-date" aria-live="polite" key={night.date}>
                <b>{when.label}</b>
                <small>{when.ago}</small>
              </div>
              <button type="button" aria-label="Next night" disabled={index >= count - 1} onClick={() => go(index + 1)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
              </button>
            </nav>
          </div>
        )}
      </div>
    </div>
  );
}
