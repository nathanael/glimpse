// Home's Manage page (design M1): every list in the app as one row each, grouped. Tap the row to
// open that list; tap the + on its right to add to it. Hidden & deleted opens a page of its own,
// here, where anything hidden or deleted can be brought back.
//
// Purely presentational: App passes the counts and owns every handler.

import { useEffect, useRef, useState } from 'react';
import { CloseButton, useRiseIn, useDragDismiss } from './overlay';
import { daysUntilPurge } from '../utils/softDelete';
import { FACTORS_LABEL } from '../utils/labels';
import './manage.css';

const KIND_LABEL = { symptom: 'Symptom', wellbeing: 'Wellbeing', supplement: 'Supplement', factor: 'Habit' };

const Plus = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;

function Row({ row }) {
  return (
    <div className="mg-r">
      <button type="button" className="mg-l" onClick={row.open}>
        <span className="mg-dot" style={{ '--c': row.c }} />
        <span className="mg-t"><b>{row.n}</b><small>{row.sub}</small></span>
        {row.count != null && <span className="mg-n">{row.count}</span>}
      </button>
      {row.add && <button type="button" className="mg-p" aria-label={row.addLabel} onClick={row.add}><Plus /></button>}
    </div>
  );
}

export default function Manage({ counts, hidden, onRestore, on, onClose }) {
  const rootRef = useRef(null);
  useRiseIn(rootRef);
  const drag = useDragDismiss(rootRef, onClose);
  const [page, setPage] = useState('main');   // 'main' | 'hidden'

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') (page === 'hidden' ? setPage('main') : onClose()); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const groups = [
    { name: 'Track', rows: [
      { n: 'Symptoms', sub: 'Lower is better', count: counts.symptoms, c: '#fb7185', open: on.symptoms, add: on.addSymptom, addLabel: 'Add a symptom' },
      { n: 'Wellbeing', sub: 'Higher is better', count: counts.wellbeing, c: '#4ade80', open: on.wellbeing, add: on.addWellbeing, addLabel: 'Add wellbeing' },
    ] },
    { name: 'Take & do', rows: [
      { n: 'Supplements', sub: 'Daily protocol', count: counts.supplements, c: '#8b5cf6', open: on.supplements, add: on.addSupplement, addLabel: 'Add a supplement' },
      { n: 'Ad hoc', sub: 'Off-list, by last taken', count: counts.adhoc, c: '#c4b5fd', open: on.adhoc, add: on.adhoc, addLabel: 'Log an ad hoc supplement' },
      { n: FACTORS_LABEL, sub: 'Things you do', count: counts.habits, c: '#3b82f6', open: on.habits, add: on.addHabit, addLabel: 'Add a habit' },
    ] },
    { name: 'Plan & records', rows: [
      { n: 'Protocol plan', sub: counts.planSub, count: counts.plan, c: '#f59e0b', open: on.plan, add: on.addPlan, addLabel: 'Plan a change' },
      { n: 'Blood pressure', sub: counts.bpSub, count: counts.bp, c: '#f472b6', open: on.bp, add: on.addBp, addLabel: 'Add a reading' },
      { n: 'Hidden & deleted', sub: 'Bring things back', count: hidden.length, c: '#6b7280', open: () => setPage('hidden') },
    ] },
  ];

  return (
    <div className="mg" ref={rootRef} role="dialog" aria-label="Manage">
      <div className="mg-top" {...drag}>
        {page === 'hidden' && (
          <button type="button" className="mg-back" aria-label="Back to Manage" onClick={() => setPage('main')}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
          </button>
        )}
        <h1>{page === 'hidden' ? 'Hidden & deleted' : 'Manage'}</h1>
        <CloseButton onClick={onClose} />
      </div>

      {page === 'main' ? (
        <div className="mg-body">
          {groups.map((g) => (
            <div key={g.name} className="mg-g">
              <span className="mg-sec">{g.name}</span>
              {g.rows.map((r) => <Row key={r.n} row={r} />)}
            </div>
          ))}
        </div>
      ) : (
        <div className="mg-body">
          {hidden.length === 0 && <p className="mg-empty">Nothing hidden or deleted.</p>}
          {hidden.map((m) => {
            const days = m.deleted ? daysUntilPurge(m.item) : null;
            return (
              <div key={`${m.kind}-${m.item.id}`} className="mg-h">
                <span className="mg-t">
                  <b>{m.item.name}</b>
                  <small>{KIND_LABEL[m.label]} · {m.deleted ? `Deleted, gone in ${days} day${days === 1 ? '' : 's'}` : 'Hidden'}</small>
                </span>
                <button type="button" className="mg-bring" onClick={() => onRestore(m)}>Bring back</button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
