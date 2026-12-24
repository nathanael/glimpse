// The flare question. Each person's flares look different, so Glimpse learns the pattern from their
// own answers: the days they said "in a flare" (Flare button or a Yes) versus the days they said
// "not a flare". Items that rise on flare days and not on the others become the pattern; once three
// flares are known it asks only when today matches. Before that it asks when several items are
// clearly above the person's own normal. The answer goes in the day's note as one plain line
// (marked "Flare check:") naming only what stood out.
import { getStripDateKeys } from './listHelpers';
import { isWellbeing } from './wellbeing';
import { getDateKey, noteText } from './helpers';
import { NA_SEVERITY, trackingModes } from './constants';

export const MIN_SYMPTOMS_UP = 3;
const MARK = 'Flare check:';
export const BASELINE_DAYS = 30;
const MIN_BASELINE_DAYS = 7; // fewer logged days than this: only the plain cut-offs below count

// A day's worst reading for one item: highest symptom, lowest wellbeing (AM and PM are not averaged,
// so a bad evening isn't hidden by a fine morning). null = nothing logged.
const PERIOD_IDS = [...new Set(Object.values(trackingModes).flatMap((m) => m.periods.map((p) => p.id)))];
const worst = (entries, s, dateKey) => {
  const vals = [];
  for (const id of PERIOD_IDS) {
    const e = (entries || {})[`${dateKey}-${s.id}-${id}`];
    if (!e || e.severity == null || e.severity === NA_SEVERITY) continue;
    vals.push(e.severity);
  }
  if (!vals.length) return null;
  return isWellbeing(s) ? Math.min(...vals) : Math.max(...vals);
};

// Unusual = clearly worse than his own last 30 days (before the viewed day): at least a full point
// and a standard deviation past his typical rating, and at least a 2 (symptom) / at most a 2
// (wellbeing). Without enough history, only a 3+ symptom or a 0-1 wellbeing counts.
export const readDay = (symptoms, entries, viewDate) => {
  const [dayKey] = getStripDateKeys(viewDate, 1);
  const before = new Date(viewDate); before.setDate(before.getDate() - 1);
  const baseKeys = getStripDateKeys(before, BASELINE_DAYS);
  const out = [];
  for (const s of symptoms || []) {
    if (s.active === false) continue;
    const v = worst(entries, s, dayKey);
    if (v === null) continue;
    const wb = isWellbeing(s);
    const base = baseKeys.map((k) => worst(entries, s, k)).filter((x) => x !== null);
    let unusual;
    let typical = null;
    if (base.length >= MIN_BASELINE_DAYS) {
      typical = base.reduce((a, b) => a + b, 0) / base.length;
      const sd = Math.sqrt(base.reduce((a, b) => a + (b - typical) ** 2, 0) / base.length);
      const gap = Math.max(1, sd);
      unusual = wb ? v <= 2 && v <= typical - gap : v >= 2 && v >= typical + gap;
    } else {
      unusual = wb ? v <= 1 : v >= 3;
    }
    out.push({ s, v, typical, unusual });
  }
  return out;
};

// ---- Learning the person's flare pattern ----
export const FLARES_TO_LEARN = 3;
const MIN_WEIGHT = 0.8;        // how clearly an item must rise on flare days (vs other answered days) to join the pattern
const MIN_SD = 0.5;            // floor on spread, so a rock-steady item can't swing wildly

// How far a day's worst reading sits past the item's own last 30 days, in spreads; positive = worse.
// null without a reading or enough history.
const zOf = (entries, s, dateKey) => {
  const v = worst(entries, s, dateKey);
  if (v === null) return null;
  const before = new Date(`${dateKey}T12:00:00`); before.setDate(before.getDate() - 1);
  const base = getStripDateKeys(before, BASELINE_DAYS).map((k) => worst(entries, s, k)).filter((x) => x !== null);
  if (base.length < MIN_BASELINE_DAYS) return null;
  const mean = base.reduce((a, b) => a + b, 0) / base.length;
  const sd = Math.max(MIN_SD, Math.sqrt(base.reduce((a, b) => a + (b - mean) ** 2, 0) / base.length));
  return (isWellbeing(s) ? mean - v : v - mean) / sd;
};

// Each day's answer, from its last "Flare check:" line: true = in a flare (incl. "still"), false = not
export const flareAnswers = (dailyNotes, beforeKey) => {
  const out = {};
  for (const key of Object.keys(dailyNotes || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || (beforeKey && key >= beforeKey)) continue;
    const lines = noteText(dailyNotes[key]).split('\n').filter((l) => l.includes(MARK) && !l.includes('flare ended'));
    if (!lines.length) continue;
    out[key] = lines[lines.length - 1].includes('in a flare');
  }
  return out;
};

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// The pattern learned from answers before `viewDate`: { learned, flares, pattern: [{ s, w }],
// notFlare: [{ s, w }], score(dateKey), threshold }. Each item's `flareSign` ('always' | 'never')
// overrides what was learned.
export const learnFlarePattern = (symptoms, entries, dailyNotes, viewDate = new Date()) => {
  const viewKey = getDateKey(viewDate);
  const answers = flareAnswers(dailyNotes, viewKey);
  const yes = Object.keys(answers).filter((k) => answers[k]);
  const no = Object.keys(answers).filter((k) => !answers[k]);
  const notes = Object.fromEntries(Object.entries(dailyNotes || {}).filter(([k]) => k < viewKey));
  const flares = flarePeriods(notes, new Date(`${viewKey}T12:00:00`)).length;
  const items = (symptoms || []).filter((s) => s.active !== false);
  const pattern = [];
  const notFlare = [];
  for (const s of items) {
    if (s.flareSign === 'never') continue;
    const zy = yes.map((k) => zOf(entries, s, k)).filter((z) => z !== null);
    const zn = no.map((k) => zOf(entries, s, k)).filter((z) => z !== null);
    // Difference in means over their spread: an item that rises on every flare beats one big outlier
    const vr = (xs) => (xs.length > 1 ? xs.reduce((a, b) => a + (b - mean(xs)) ** 2, 0) / (xs.length - 1) : 1);
    const zn2 = zn.length >= 2;
    let w = zy.length >= 2 ? (mean(zy) - (zn2 ? mean(zn) : 0)) / Math.sqrt((vr(zy) + (zn2 ? vr(zn) : 1)) / 2 + 0.25) : 0;
    if (s.flareSign === 'always') w = Math.max(w, 1);
    if (w >= MIN_WEIGHT) pattern.push({ s, w });
    else if (w <= -MIN_WEIGHT) notFlare.push({ s, w: -w });
  }
  pattern.sort((a, b) => b.w - a.w);
  notFlare.sort((a, b) => b.w - a.w);
  const hits = (key) => pattern
    .map(({ s, w }) => ({ s, w, z: zOf(entries, s, key) }))
    .filter((h) => h.z !== null && h.z >= 1);
  const score = (key) => hits(key).reduce((a, h) => a + h.w * h.z, 0);
  const ys = yes.map(score);
  const ns = no.map(score);
  const threshold = ys.length
    ? (ns.length ? (mean(ys) + mean(ns)) / 2 : mean(ys) / 2)
    : Infinity;
  const learned = flares >= FLARES_TO_LEARN && pattern.length > 0;
  const ignored = items.filter((s) => s.flareSign === 'never');
  return { learned, flares, pattern, notFlare, ignored, hits, score, threshold };
};

// What the flare question needs for a day: whether to ask, and the items behind it (most telling
// first). Learned: today matches the pattern. Not yet: several items unusual.
export const flarePrompt = (symptoms, entries, viewDate, dailyNotes = {}) => {
  const model = learnFlarePattern(symptoms, entries, dailyNotes, viewDate);
  const [key] = getStripDateKeys(viewDate, 1);
  if (model.learned) {
    const hits = model.hits(key).sort((a, b) => b.w * b.z - a.w * a.z);
    // Two pattern items up together, or one the person marked Always (it can ask on its own)
    const due = model.score(key) >= model.threshold && (hits.length >= 2 || hits.some((h) => h.s.flareSign === 'always'));
    return { due, learned: true, up: hits.map((h) => h.s) };
  }
  const rows = readDay(symptoms, entries, viewDate);
  const dist = (r) => (r.typical === null ? 0 : Math.abs(r.v - r.typical));
  const up = rows.filter((r) => r.unusual).sort((a, b) => dist(b) - dist(a)).map((r) => r.s);
  // Several = 3, or more for someone tracking a long list (15% of it), so a big list isn't noisier
  const several = Math.max(MIN_SYMPTOMS_UP, Math.ceil(rows.length * 0.15));
  return { due: up.length >= several, learned: false, up };
};

// Only the unusual items, for the note line and Start flare
export const unusualToday = (symptoms, entries, viewDate, dailyNotes) => {
  const up = flarePrompt(symptoms, entries, viewDate, dailyNotes).up;
  if (up.length) return up;
  return readDay(symptoms, entries, viewDate).filter((r) => r.unusual).map((r) => r.s);
};

export const flareAnswered = (noteText) => (noteText || '').includes(MARK);

// A low wellbeing rating reads as "low calm body"; symptoms read as their name
const label = (s) => (isWellbeing(s) ? `low ${s.name.toLowerCase()}` : s.name);
export const flareNoteLine = ({ flare, up, causes }) => {
  const what = up?.length ? `unusual for me: ${up.map(label).join(', ')}` : 'started by hand';
  if (!flare) return `${MARK} not a flare (${what}).`;
  const why = (causes || '').trim();
  return `${MARK} in a flare (${what}).${why ? ` Possible contributors: ${why}` : ''}`;
};
export const unusualLabel = label;

// "Currently flaring": the latest flare line in the day notes of the last few weeks says "in a
// flare". Ending it adds FLARE_ENDED to today's note, so the state syncs like every other note.
export const FLARE_ENDED = `${MARK} flare ended.`;
// "Still flaring?" at a check-in, answered Yes. Reads as "in a flare", so the flare carries on.
export const stillFlaringLine = (up) => `${MARK} still in a flare${up?.length ? ` (unusual for me: ${up.map(label).join(', ')})` : ''}.`;
const LOOKBACK_DAYS = 30;
export const currentFlare = (dailyNotes, today = new Date()) => {
  for (let i = 0; i < LOOKBACK_DAYS; i++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    const lines = noteText((dailyNotes || {})[getDateKey(d)]).split('\n').filter((l) => l.includes(MARK));
    if (lines.length) return lines[lines.length - 1].includes('in a flare') ? { since: getDateKey(d) } : null;
  }
  return null;
};

// Flare periods for the Progress chart, from the same "Flare check:" lines: a flare starts on an
// "in a flare" answer and runs until "flare ended", or until the day before a later "not a flare".
// Overlapping or back-to-back runs merge (ending and restarting on the same day is one flare).
// One still open runs to today while currentFlare says so, else it stops on its last flare line.
// Returns [{ start, end, ongoing }] with YYYY-MM-DD keys, oldest first.
const shiftKey = (key, n) => { const d = new Date(`${key}T12:00:00`); d.setDate(d.getDate() + n); return getDateKey(d); };
export const flarePeriods = (dailyNotes, today = new Date()) => {
  const keys = Object.keys(dailyNotes || {}).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)).sort();
  const runs = [];
  let open = null;
  let lastLine = null;
  for (const key of keys) {
    const lines = noteText(dailyNotes[key]).split('\n').filter((l) => l.includes(MARK));
    for (const l of lines) {
      lastLine = key;
      if (l.includes('in a flare')) { if (!open) open = key; }
      else if (l.includes('flare ended')) { if (open) { runs.push({ start: open, end: key }); open = null; } }
      else if (l.includes('not a flare') && open) {
        const prev = shiftKey(key, -1);
        runs.push({ start: open, end: prev < open ? open : prev });
        open = null;
      }
    }
  }
  const todayKey = getDateKey(today);
  if (open) {
    const ongoing = !!currentFlare(dailyNotes, today);
    runs.push({ start: open, end: ongoing && todayKey > lastLine ? todayKey : lastLine, ongoing });
  }
  const out = [];
  for (const r of runs) {
    const prev = out[out.length - 1];
    if (prev && r.start <= shiftKey(prev.end, 1)) {
      if (r.end > prev.end) prev.end = r.end;
      prev.ongoing = !!(prev.ongoing || r.ongoing);
    } else out.push({ ongoing: false, ...r });
  }
  return out;
};

// What a check-in asks when its last item is logged: while a flare is on (today only), "Still
// flaring?" every time; otherwise the flare question whenever it's due, even if an earlier check-in
// that day already answered it. null = nothing to ask.
export const checkinFlareAsk = (symptoms, entries, dailyNotes, date, today = new Date()) => {
  const isToday = getDateKey(date) === getDateKey(today);
  const prompt = flarePrompt(symptoms, entries, date, dailyNotes);
  const on = isToday ? currentFlare(dailyNotes, today) : null;
  if (on) {
    const run = flarePeriods(dailyNotes, today).find((r) => r.ongoing);
    return { kind: 'still', since: run?.start || on.since, up: prompt.up };
  }
  return prompt.due ? { kind: 'ask', ...prompt } : null;
};
