// The flare question. Nate's own flare signals are high irritability, low mood and brain fog: when
// two of them show up on the same day, Tracking asks once whether it's a flare and what might have
// contributed. Low mood (or high depression) is his main flare sign, so it asks on its own. (Three or more other symptoms clearly above his own normal also ask.) The answer goes
// in the day's note as one plain line (marked "Flare check:") that names only what was unusual for
// him that day, never everything he rated.
import { getStripDateKeys } from './listHelpers';
import { isWellbeing } from './wellbeing';
import { getDateKey, noteText } from './helpers';
import { NA_SEVERITY, trackingModes } from './constants';

export const MIN_SYMPTOMS_UP = 3;
const MARK = 'Flare check:';
export const BASELINE_DAYS = 30;
const MIN_BASELINE_DAYS = 7; // fewer logged days than this: only the plain cut-offs below count

// The flare signals, matched by name so renaming "Low mood" vs a wellbeing "Mood" both work
const SIGNALS = [
  { key: 'irritability', label: 'high irritability', test: (s) => /irritab/i.test(s.name) },
  { key: 'mood', label: 'low mood', test: (s) => /\bmood\b|depress/i.test(s.name), labelFor: (s) => (/depress/i.test(s.name) ? 'high depression' : 'low mood') },
  { key: 'fog', label: 'brain fog', test: (s) => /brain\s*fog/i.test(s.name) },
];
export const signalOf = (s) => SIGNALS.find((g) => g.test(s));
// Signals that ask on their own, without a second one (Nate: mood is his main flare issue)
const ASKS_ALONE = ['mood'];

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
    const strong = wb ? v <= 1 : v >= 3; // a flare signal also counts on its own at this level
    const sig = signalOf(s);
    out.push({ s, v, typical, unusual, signal: sig && (unusual || strong) ? sig : null });
  }
  return out;
};

// What the flare question needs for a day: whether to ask, the signals that fired, and the
// unusual items (signals first, then the rest by how far past normal they are).
export const flarePrompt = (symptoms, entries, viewDate) => {
  const rows = readDay(symptoms, entries, viewDate);
  const signals = SIGNALS.filter((g) => rows.some((r) => r.signal === g));
  const labelOf = (g) => { const r = rows.find((x) => x.signal === g); return g.labelFor ? g.labelFor(r.s) : g.label; };
  const dist = (r) => (r.typical === null ? 0 : Math.abs(r.v - r.typical));
  const up = rows
    .filter((r) => r.unusual || r.signal)
    .sort((a, b) => (b.signal ? 1 : 0) - (a.signal ? 1 : 0) || dist(b) - dist(a))
    .map((r) => r.s);
  const othersUp = rows.filter((r) => r.unusual && !r.signal && !isWellbeing(r.s)).length;
  const due = signals.length >= 2 || signals.some((g) => ASKS_ALONE.includes(g.key)) || othersUp >= MIN_SYMPTOMS_UP;
  return { due, signals: signals.map(labelOf), up };
};

// Only the unusual items, for the note line and Start flare
export const unusualToday = (symptoms, entries, viewDate) => flarePrompt(symptoms, entries, viewDate).up;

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
  const prompt = flarePrompt(symptoms, entries, date);
  const on = isToday ? currentFlare(dailyNotes, today) : null;
  if (on) {
    const run = flarePeriods(dailyNotes, today).find((r) => r.ongoing);
    return { kind: 'still', since: run?.start || on.since, up: prompt.up };
  }
  return prompt.due ? { kind: 'ask', ...prompt } : null;
};
