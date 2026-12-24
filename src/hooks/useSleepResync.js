import { useCallback, useEffect, useRef, useState } from 'react';
import { getFirebaseDb } from '../utils/firebase';

// The Sleep page's resync button. A phone can't reach the Mac's Garmin service, so the ask goes
// through Firestore: users/{uid}/garminResync/request = { date, status: 'requested', requestedAt }.
// The Mac (resync_watch.py in the garmin repo, run by its always-on server) checks that doc every
// 30s, re-pulls that one night from Garmin, pushes it, and sets status to 'running', then 'done'
// (with `changed`: whether Garmin's numbers differed) or 'failed' (with `error`).
//
// phase: idle | asking (written, Mac hasn't picked it up) | running | updated | same | noanswer | failed
const NO_ANSWER_MS = 90 * 1000; // the Mac checks every 30s; three misses means it's asleep or off
const RESULT_MS = 4000; // how long a result word stays before the button goes back to idle

export function useSleepResync(user) {
  const uid = user?.uid;
  const [phase, setPhase] = useState('idle');
  const pending = useRef(null); // date being resynced (kept after 'noanswer' so a late answer lands)
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const timers = useRef([]);

  const clearTimers = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  const settle = (next) => {
    clearTimers();
    setPhase(next);
    timers.current.push(setTimeout(() => setPhase('idle'), RESULT_MS));
  };

  useEffect(() => {
    const db = uid && getFirebaseDb();
    if (!db) return undefined;
    const ref = db.collection('users').doc(uid).collection('garminResync').doc('request');
    const unsub = ref.onSnapshot((snap) => {
      const d = snap.data();
      // Only answers to this page's own ask count, not an old result sitting in the doc
      if (!d || !pending.current || d.date !== pending.current) return;
      if (d.status === 'running') {
        clearTimers();
        setPhase('running');
      } else if (d.status === 'done') {
        pending.current = null;
        localStorage.removeItem('garminSleepCache');
        window.dispatchEvent(new Event('garmin-sleep-synced'));
        settle(d.changed ? 'updated' : 'same');
      } else if (d.status === 'failed') {
        pending.current = null;
        settle('failed');
      }
    }, (e) => console.warn('[useSleepResync] listen failed:', e));
    return () => { unsub(); clearTimers(); };
  }, [uid]);

  const resync = useCallback(async (date) => {
    const db = uid && getFirebaseDb();
    if (!db || !date || phaseRef.current === 'asking' || phaseRef.current === 'running') return;
    pending.current = date;
    clearTimers();
    setPhase('asking');
    try {
      await db.collection('users').doc(uid).collection('garminResync').doc('request')
        .set({ date, status: 'requested', requestedAt: new Date(), changed: null, error: null });
      timers.current.push(setTimeout(() => {
        if (pending.current !== date) return;
        // Keep listening: if the Mac wakes up later its answer still lands
        setPhase('noanswer');
        timers.current.push(setTimeout(() => setPhase((p) => (p === 'noanswer' ? 'idle' : p)), RESULT_MS));
      }, NO_ANSWER_MS));
    } catch (e) {
      console.warn('[useSleepResync] request failed:', e);
      pending.current = null;
      settle('failed');
    }
  }, [uid]);

  const busy = phase === 'asking' || phase === 'running';
  return { phase, busy, resync, available: !!uid };
}
