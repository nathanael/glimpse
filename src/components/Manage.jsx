// Home's Manage page (design M1): every list in the app as one row each, grouped. Tap the row to
// open that list; tap the + on its right to add to it. Hidden & deleted opens a page of its own,
// here, where anything hidden or deleted can be brought back.
//
// Purely presentational: App passes the counts and owns every handler.

import { useEffect, useRef, useState } from 'react';
import { useRiseIn, useDragDismiss } from './overlay';
import NavBar from './NavBar';
import { GuideTip } from './Guide';
import { daysUntilPurge } from '../utils/softDelete';
import { FACTORS_LABEL } from '../utils/labels';
import { BLOCKS, blocksFor, toggleBlock } from '../utils/checkinBlocks';
import './manage.css';

const KIND_LABEL = { symptom: 'Symptom', wellbeing: 'Wellbeing', supplement: 'Supplement', factor: 'Habit' };

const Gear = () => <svg className="u-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>;
const Plus = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;

// A list row's sub line and green tint from today's progress: "3 of 12 rated today"
const progress = (t, verb, fallback) => (!t || !t.all ? { sub: fallback } : { sub: `${t.n} of ${t.all} ${verb} today`, full: t.n === t.all });

function Row({ row }) {
  return (
    <div className="mg-r">
      <button type="button" className={`u-row tap mg-l${row.setting ? ' quiet' : ''}${row.full ? ' on' : ''}`} onClick={row.open}>
        {row.setting ? <Gear /> : <span className="u-dot" style={{ '--c': row.c }} />}
        <span className="u-t"><b>{row.n}</b><small>{row.sub}</small></span>
        {row.count != null && <span className="u-val">{row.count}</span>}
        {row.setting && <svg className="u-ico chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>}
      </button>
      {row.add && <button type="button" className="u-btn tint mg-p" aria-label={row.addLabel} onClick={row.add}><Plus /></button>}
    </div>
  );
}

// Check-in page (design C3): which blocks the check-in asks, per time period, in the order it asks
function CheckinBlocks({ blocks, setBlocks, periods, counts }) {
  const [period, setPeriod] = useState(() => (periods.length > 1 && new Date().getHours() < 12 ? periods[0].id : periods[periods.length - 1].id));
  const on = blocksFor(blocks, period);
  const sub = { symptoms: `${counts.symptoms} items`, wellbeing: `${counts.wellbeing} items`, habits: `${counts.habits} items`, supplements: 'Did you take these? Only what is unchecked' };
  let n = 0;
  return (
    <div className="u-list mg-body">
      {periods.length > 1 && (
        <div className="u-seg mg-seg" role="group" aria-label="Check-in">
          {periods.map((p) => <button key={p.id} type="button" className={p.id === period ? 'on' : ''} onClick={() => setPeriod(p.id)}>{p.id === 'morning' ? 'Morning' : p.id === 'evening' ? 'Evening' : p.label}</button>)}
        </div>
      )}
      {BLOCKS.map((b) => {
        const yes = !!on[b.id];
        if (yes) n += 1;
        return (
          <button key={b.id} type="button" className={`u-row tap mg-blk${yes ? ' sel' : ''}`} style={{ '--c': b.color }} aria-pressed={yes} onClick={() => setBlocks(toggleBlock(blocks, period, b.id))}>
            <span className="mg-num">{yes ? n : ''}</span>
            <span className="u-t"><b>{b.id === 'habits' ? FACTORS_LABEL : b.label}</b><small>{sub[b.id]}</small></span>
          </button>
        );
      })}
      <p className="u-note">Tap to add or remove. Each list also has its own Hide.</p>
    </div>
  );
}

export default function Manage({ counts, today = {}, hidden, onRestore, on, onClose, checkin, tracks = {}, onTrack }) {
  const rootRef = useRef(null);
  useRiseIn(rootRef);
  const drag = useDragDismiss(rootRef, onClose);
  const [page, setPage] = useState('main');   // 'main' | 'hidden' | 'checkin'
  const [more, setMore] = useState(false);     // the More section at the bottom, closed each time

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') (page !== 'main' ? setPage('main') : onClose()); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // The lists they track lead; everything used less often waits under More at the bottom:
  // Check-in settings, Protocol plan, Blood pressure, lists they don't track yet, then Hidden & deleted.
  const lists = [
    { id: 'symptoms', sec: 'Track', n: 'Symptoms', ...progress(today.symptoms, 'rated', 'Lower is better'), c: '#fb7185', open: on.symptoms, add: on.addSymptom, addLabel: 'Add a symptom' },
    { id: 'wellbeing', sec: 'Track', n: 'Wellbeing', ...progress(today.wellbeing, 'rated', 'Higher is better'), c: '#4ade80', open: on.wellbeing, add: on.addWellbeing, addLabel: 'Add wellbeing' },
    { id: 'supplements', sec: 'Take & do', n: 'Supplements', ...progress(today.supplements, 'taken', 'Daily protocol'), c: '#8b5cf6', open: on.supplements, add: on.addSupplement, addLabel: 'Add a supplement' },
    { id: 'habits', sec: 'Take & do', n: FACTORS_LABEL, ...progress(today.habits, 'done', 'Things you do'), c: '#3b82f6', open: on.habits, add: on.addHabit, addLabel: 'Add a habit' },
  ];
  const tracked = (r) => tracks[r.id] !== false;
  const groups = ['Track', 'Take & do']
    .map((name) => ({ name, rows: lists.filter((r) => r.sec === name && tracked(r)) }))
    .filter((g) => g.rows.length > 0);
  const moreRows = [
    ...(checkin ? [{ n: 'Check-in settings', sub: 'What it asks, morning and evening', setting: true, open: () => setPage('checkin') }] : []),
    { n: 'Protocol plan', sub: counts.planSub, count: counts.plan, c: '#f59e0b', open: on.plan, add: on.addPlan, addLabel: 'Plan a change' },
    { n: 'Blood pressure', sub: counts.bpSub, count: counts.bp, c: '#f472b6', open: on.bp, add: on.addBp, addLabel: 'Add a reading' },
    ...lists.filter((r) => !tracked(r)).map((r) => ({ n: r.n, sub: 'Not tracked yet · tap to start', c: r.c, open: () => onTrack?.(r.id) })),
  ];

  return (
    <div className="u-screen mg" ref={rootRef} role="dialog" aria-label="Manage">
      <NavBar
        className="mg-top"
        {...drag}
        back={page !== 'main' ? () => setPage('main') : onClose}
        backLabel={page !== 'main' ? 'Manage' : 'Home'}
        title={page === 'hidden' ? 'Hidden & deleted' : page === 'checkin' ? 'Check-in settings' : 'Manage'}
      />

      {page === 'checkin' ? (
        <CheckinBlocks {...checkin} counts={counts} />
      ) : page === 'main' ? (
        <div className="u-list mg-body">
          <GuideTip id="manage" className="mg-tip">Every list lives here. Tap a row to open it, or + to add to it. In a list, swipe a row left to edit or hide it, and hold to drag it into order.</GuideTip>
          {groups.map((g) => (
            <div key={g.name} className="u-list">
              <span className="u-sec">{g.name}</span>
              {g.rows.map((r) => <Row key={r.n} row={r} />)}
            </div>
          ))}
          <button type="button" className={`u-row tap quiet mg-more${more ? ' open' : ''}`} aria-expanded={more} onClick={() => setMore(!more)}>
            <span className="u-t"><b>More</b><small>{more ? 'Less used lists and settings' : 'Plan, blood pressure, settings'}</small></span>
            <svg className="u-ico chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
          </button>
          {more && (
            <div className="u-list mg-more-list">
              {moreRows.map((r) => <Row key={r.n} row={r} />)}
              <button type="button" className="u-btn link mg-hidden" onClick={() => setPage('hidden')}>Hidden &amp; deleted{hidden.length ? ` · ${hidden.length}` : ''}</button>
            </div>
          )}
        </div>
      ) : (
        <div className="u-list mg-body">
          {hidden.length === 0 && <p className="u-empty">Nothing hidden or deleted.</p>}
          {hidden.map((m) => {
            const days = m.deleted ? daysUntilPurge(m.item) : null;
            return (
              <div key={`${m.kind}-${m.item.id}`} className="u-row mg-h">
                <span className="u-t">
                  <b>{m.item.name}</b>
                  <small>{KIND_LABEL[m.label]} · {m.deleted ? `Deleted, gone in ${days} day${days === 1 ? '' : 's'}` : 'Hidden'}</small>
                </span>
                <button type="button" className="u-btn tint sm" onClick={() => onRestore(m)}>Bring back</button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
