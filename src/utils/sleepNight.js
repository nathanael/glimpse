// The numbers behind the Sleep page opened from Home's Sleep tile: one Garmin night at a time,
// with its score, time asleep against need, stages, four vitals and the seven nights up to it.
// The 7-night columns are sleep scores (out of 100). Pure, so SleepNight.jsx stays presentational. A row's `date` is the morning the night ended.

import { asleepMinutes, scoreVerdict, shiftDate } from './sleepInsights';

const mean = (xs) => {
  const v = xs.filter((x) => Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
const mins = (s) => (Number.isFinite(s) ? Math.round(s / 60) : 0);

/** Nights with a date, oldest first, one row per date. */
export function sortedNights(days) {
  const byDate = new Map();
  for (const d of days || []) if (d?.date) byDate.set(d.date, d);
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function hrvTone(row) {
  const status = String(row.hrvStatus || '').toUpperCase();
  if (status === 'BALANCED') return 'good';
  if (status === 'UNBALANCED') return 'ok';
  if (status === 'LOW' || status === 'POOR') return 'bad';
  if (!Number.isFinite(row.hrvWeeklyAvg)) return 'none';
  return row.hrvOvernight >= row.hrvWeeklyAvg * 0.9 ? 'good' : row.hrvOvernight >= row.hrvWeeklyAvg * 0.75 ? 'ok' : 'bad';
}

/** HRV, resting HR, lowest SpO2 and overnight stress for `row`, with a tone each; `week` is the 7 nights to it. */
export function nightVitals(row, week) {
  const rhrAvg = mean(week.map((d) => d?.restingHr));
  const out = [];
  if (Number.isFinite(row.hrvOvernight)) {
    out.push({ key: 'hrv', label: 'HRV', value: Math.round(row.hrvOvernight), unit: 'ms', tone: hrvTone(row),
      sub: Number.isFinite(row.hrvWeeklyAvg) ? `Week avg ${Math.round(row.hrvWeeklyAvg)}` : 'Overnight' });
  }
  if (Number.isFinite(row.restingHr)) {
    const r = row.restingHr;
    out.push({ key: 'rhr', label: 'Resting HR', value: Math.round(r), unit: 'bpm',
      tone: rhrAvg == null ? 'none' : r <= rhrAvg + 2 ? 'good' : r <= rhrAvg + 5 ? 'ok' : 'bad',
      sub: rhrAvg != null ? `Week avg ${Math.round(rhrAvg)}` : 'Overnight' });
  }
  if (Number.isFinite(row.lowestSpo2)) {
    const s = row.lowestSpo2;
    out.push({ key: 'spo2', label: 'Lowest SpO2', value: Math.round(s), unit: '%', tone: s >= 92 ? 'good' : s >= 88 ? 'ok' : 'bad',
      sub: Number.isFinite(row.averageSpo2) ? `Avg ${Math.round(row.averageSpo2)}%` : 'Overnight' });
  }
  if (Number.isFinite(row.avgSleepStress)) {
    // Garmin's average stress while asleep, 0-100, lower is calmer; 25 and under counts as rest.
    const v = row.avgSleepStress, avg = mean(week.map((d) => d?.avgSleepStress));
    out.push({ key: 'stress', label: 'Overnight stress', value: Math.round(v), unit: '', tone: v <= 20 ? 'good' : v <= 30 ? 'ok' : 'bad',
      sub: avg != null ? `Week avg ${Math.round(avg)}` : 'Average asleep' });
  }
  return out;
}

const hm = (m) => `${Math.floor(m / 60)}:${String(Math.round(m) % 60).padStart(2, '0')}`;

// Every number on the page can swap into the 7-night columns. `floor` is where a column starts, so
// values that sit in a narrow band (SpO2 in the 80s-90s) still show their differences; `top` fixes
// the scale, otherwise the week's highest night fills the column.
export const SLEEP_METRICS = {
  score: { label: 'Sleep score', get: (d) => d.sleepScore, top: 100, fmt: (v) => `${Math.round(v)}` },
  asleep: { label: 'Time asleep', get: (d) => asleepMinutes(d), fmt: hm },
  deep: { label: 'Deep, minutes', get: (d) => (Number.isFinite(d.deepSleepSeconds) ? mins(d.deepSleepSeconds) : null), fmt: (v) => `${Math.round(v)}` },
  light: { label: 'Light, minutes', get: (d) => (Number.isFinite(d.lightSleepSeconds) ? mins(d.lightSleepSeconds) : null), fmt: (v) => `${Math.round(v)}` },
  rem: { label: 'REM, minutes', get: (d) => (Number.isFinite(d.remSleepSeconds) ? mins(d.remSleepSeconds) : null), fmt: (v) => `${Math.round(v)}` },
  awake: { label: 'Awake, minutes', get: (d) => (Number.isFinite(d.awakeSleepSeconds) ? mins(d.awakeSleepSeconds) : null), fmt: (v) => `${Math.round(v)}` },
  hrv: { label: 'HRV, ms', get: (d) => d.hrvOvernight, fmt: (v) => `${Math.round(v)}` },
  rhr: { label: 'Resting HR, bpm', get: (d) => d.restingHr, floor: 30, fmt: (v) => `${Math.round(v)}` },
  spo2: { label: 'Lowest SpO2, %', get: (d) => d.lowestSpo2, floor: 75, top: 100, fmt: (v) => `${Math.round(v)}` },
  stress: { label: 'Overnight stress', get: (d) => d.avgSleepStress, fmt: (v) => `${Math.round(v)}` },
};

/** The 7 columns for one metric: { label, avg, bars: [{ date, index, value, text, height 0..1 }] }. */
export function weekBars(summary, key) {
  const m = SLEEP_METRICS[key] || SLEEP_METRICS.score;
  const vals = summary.week.map((w) => {
    const v = w.row ? m.get(w.row) : null;
    return Number.isFinite(v) ? v : null;
  });
  const floor = m.floor ?? 0;
  const top = m.top ?? Math.max(floor + 1, ...vals.filter((v) => v != null));
  const avg = mean(vals);
  return {
    label: m.label,
    avg: avg == null ? null : m.fmt(avg),
    bars: summary.week.map((w, i) => {
      const v = vals[i];
      return { date: w.date, index: w.index, value: v, text: v == null ? null : m.fmt(v),
        height: v == null ? 0 : Math.max(0.04, Math.min(1, (v - floor) / (top - floor))) };
    }),
  };
}

// Garmin's optimal share of total sleep per stage (sleepScores.*Percentage optimalStart/End in
// Garmin Connect; the same for every user). In range = green; Garmin calls a night a few points out
// "Fair" (seen at 6 points), so amber up to 10 points out, red beyond.
export const STAGE_RANGES = { deep: [16, 33], light: [30, 64], rem: [21, 31] };
const QUALIFIER_TONE = { EXCELLENT: 'good', GOOD: 'good', FAIR: 'ok', POOR: 'bad' };

/** Range mark per stage: { deep, light, rem, awake } each { tone: 'good'|'ok'|'bad', dir: 'in'|'up'|'down' }
 *  or null when the night can't be rated. Garmin's own rating wins for the colour when the night
 *  carries one (stageQualifiers); the direction comes from the share of sleep. Awake is rated by
 *  wake-ups (Garmin: 0-1 good), so it stays null until a night has awakeCount. */
export function stageMarks(row) {
  const q = row?.stageQualifiers || {};
  const secs = { deep: row?.deepSleepSeconds, light: row?.lightSleepSeconds, rem: row?.remSleepSeconds };
  const total = Object.values(secs).reduce((a, v) => a + (Number.isFinite(v) ? v : 0), 0);
  const out = {};
  for (const k of Object.keys(STAGE_RANGES)) {
    if (!total || !Number.isFinite(secs[k])) { out[k] = null; continue; }
    const pct = (secs[k] / total) * 100;
    const [lo, hi] = STAGE_RANGES[k];
    const gap = pct < lo ? lo - pct : pct > hi ? pct - hi : 0;
    const tone = QUALIFIER_TONE[String(q[k] || '').toUpperCase()] || (gap === 0 ? 'good' : gap <= 10 ? 'ok' : 'bad');
    out[k] = { tone, dir: gap === 0 ? 'in' : pct < lo ? 'down' : 'up' };
  }
  const n = row?.awakeCount;
  out.awake = Number.isFinite(n)
    ? { tone: QUALIFIER_TONE[String(q.awake || '').toUpperCase()] || (n <= 1 ? 'good' : n <= 3 ? 'ok' : 'bad'), dir: n <= 1 ? 'in' : 'up' }
    : null;
  return out;
}

/** Time asleep against Garmin's sleep need: { text, tone }, or null without a need. */
export function needLine(asleep, need) {
  if (asleep == null || !Number.isFinite(need) || need <= 0) return null;
  const diff = Math.round(asleep - need);
  const fmt = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m} min`);
  if (diff >= 0) return { text: diff < 5 ? 'Met your need' : `${fmt(diff)} over your need`, tone: 'good' };
  return { text: `${fmt(-diff)} under your need`, tone: -diff <= need * 0.12 ? 'ok' : 'bad' };
}

/** Everything the page shows for night `index` of sortedNights(days). */
export function nightSummary(nights, index) {
  const row = nights[index];
  if (!row) return null;
  const asleep = asleepMinutes(row);
  const have = new Map(nights.map((d) => [d.date, d]));
  const week = [6, 5, 4, 3, 2, 1, 0].map((n) => {
    const date = shiftDate(row.date, -n);
    const d = have.get(date);
    return { date, minutes: d ? asleepMinutes(d) : null, score: d?.sleepScore ?? null, row: d || null, index: d ? nights.indexOf(d) : -1 };
  });
  const scoreAvg = mean(week.map((w) => w.score));
  return {
    date: row.date,
    score: row.sleepScore ?? null,
    verdict: scoreVerdict(row.sleepScore ?? null).label,
    asleep,
    need: needLine(asleep, row.sleepNeedMinutes),
    stages: { deep: mins(row.deepSleepSeconds), light: mins(row.lightSleepSeconds), rem: mins(row.remSleepSeconds), awake: mins(row.awakeSleepSeconds) },
    stageMarks: stageMarks(row),
    vitals: nightVitals(row, week.map((w) => have.get(w.date))),
    week,
    weekScoreAvg: scoreAvg == null ? null : Math.round(scoreAvg),
  };
}
