import { getFirebaseAuth, getFirebaseDb } from './firebase';

// Daily Garmin step totals, written by the Mac's garmy sync (glimpse_push.py) to
// users/{uid}/garminDaily/{YYYY-MM-DD} as { date, steps, stepGoal, distanceMeters, syncedAt }.
// Read on demand only (backup), so it costs no Firestore reads on a normal app load.
export async function fetchGarminSteps() {
  const uid = getFirebaseAuth()?.currentUser?.uid;
  const db = getFirebaseDb();
  if (!uid || !db) return [];
  const snap = await db.collection('users').doc(uid).collection('garminDaily').get();
  return snap.docs
    .map((d) => {
      const { syncedAt, ...rest } = d.data();
      return { ...rest, syncedAt: syncedAt?.toDate ? syncedAt.toDate().toISOString() : syncedAt ?? null };
    })
    .filter((d) => d.date)
    .sort((a, b) => a.date.localeCompare(b.date));
}
