import { getFirebaseAuth, getFirebaseDb } from './firebase';

// Daily Garmin step totals, written by the Mac's garmy sync (glimpse_push.py) to
// users/{uid}/garminDaily/{YYYY-MM-DD} as { date, steps, stepGoal, distanceMeters, syncedAt }.
const rowOf = (d) => {
  const { syncedAt, ...rest } = d.data();
  return { ...rest, syncedAt: syncedAt?.toDate ? syncedAt.toDate().toISOString() : syncedAt ?? null };
};

// Every row, read on demand (Save backup).
export async function fetchGarminSteps() {
  const uid = getFirebaseAuth()?.currentUser?.uid;
  const db = getFirebaseDb();
  if (!uid || !db) return [];
  const snap = await db.collection('users').doc(uid).collection('garminDaily').get();
  return snap.docs.map(rowOf).filter((d) => d.date).sort((a, b) => a.date.localeCompare(b.date));
}

// The phone Progress chart's Steps overlay. Rows are kept in localStorage so the bars draw at once
// from the last copy; the cloud is then asked only for the last few days (late Garmin fill-ins come
// along), or for everything when there is no copy yet. Before v7.31.1 the chart waited on a full
// read with no stored copy and no retry, so a slow or stalled read on a cold start left the bars
// empty until something else woke the connection (often switching away and back).
const CACHE_KEY = 'garminStepsCache';

function readCache() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    return { days: Array.isArray(parsed?.days) ? parsed.days : [], fullAt: parsed?.fullAt || 0 };
  } catch {
    return { days: [], fullAt: 0 };
  }
}

export function readStepsCache() {
  return readCache().days;
}

function writeStepsCache(days, fullAt) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ days, fullAt })); } catch { /* quota / private mode */ }
}

function daysBefore(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

const READ_TIMEOUT_MS = 12000;
const FRESH_MS = 5 * 60 * 1000;
let inflight = null;
let lastOkAt = 0;

// Resolves with the merged rows (the stored copy if the read fails or times out). A good read is
// reused for 5 minutes; a failed one is tried again on the next call.
export function refreshGarminSteps() {
  if (inflight) return inflight;
  const { days: cachedDays, fullAt } = readCache();
  if (cachedDays.length && Date.now() - lastOkAt < FRESH_MS) return Promise.resolve(cachedDays);
  const uid = getFirebaseAuth()?.currentUser?.uid;
  const db = getFirebaseDb();
  if (!uid || !db) return Promise.resolve(cachedDays);
  const base = db.collection('users').doc(uid).collection('garminDaily');
  const newest = cachedDays.length ? cachedDays[cachedDays.length - 1].date : null;
  // Everything once a day (an older day re-fetched on the Mac shows up too), otherwise the last few days.
  const full = !newest || Date.now() - fullAt > 24 * 60 * 60 * 1000;
  const query = full ? base : base.where('date', '>=', daysBefore(newest, 3));
  const read = query.get().then((snap) => snap.docs.map(rowOf).filter((d) => d.date));
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('steps read timed out')), READ_TIMEOUT_MS));
  inflight = Promise.race([read, timeout])
    .then((rows) => {
      const byDate = new Map((full ? [] : cachedDays).map((d) => [d.date, d]));
      rows.forEach((r) => byDate.set(r.date, r));
      const merged = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
      if (merged.length) { writeStepsCache(merged, full ? Date.now() : fullAt); lastOkAt = Date.now(); }
      return merged.length ? merged : cachedDays;
    })
    .catch((e) => {
      console.warn('[garminSteps] read failed:', e);
      return cachedDays;
    })
    .finally(() => { inflight = null; });
  return inflight;
}
