// The numbers on Home's four stat tiles: supplements, health score, sleep and blood pressure.
// Pure over the raw stores, like homeSummary.js, so Home stays presentational.

import { getDateKey, isScheduledForDate } from './helpers';
import { computeHealthScore } from './healthScore';
import { METRICS as SLEEP_METRICS, valueForRow } from './sleepMetrics';
import { bpCategory, lastRecord } from './bloodPressure';
import { getDailyValue } from './chartHelpers';
import { isWellbeing } from './wellbeing';

const dayBefore = (date, n) => { const d = new Date(date); d.setDate(d.getDate() - n); return d; };
const mean = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

/**
 * Today's health score, the last 7 days' scores oldest first (null where nothing was logged) and
 * this week's average against the week before.
 */
export function healthTrend(symptoms, entries, trackingMode, date = new Date()) {
  const score = (n) => computeHealthScore(symptoms || [], entries || {}, getDateKey(dayBefore(date, n)), trackingMode).score;
  const points = [6, 5, 4, 3, 2, 1, 0].map(score);
  const prev = [13, 12, 11, 10, 9, 8, 7].map(score);
  const week = mean(points.filter((v) => v != null));
  const before = mean(prev.filter((v) => v != null));
  return { today: points[6], points, week, change: week != null && before != null ? week - before : null };
}

// The Home tiles' faded graphs: one value per day for the last `days` days, oldest first, null
// where there's nothing to show.
const MONTH = 30;
const lastDays = (date, days = MONTH) => Array.from({ length: days }, (_, i) => dayBefore(date, days - 1 - i));

export function healthMonth(symptoms, entries, trackingMode, date = new Date(), n = MONTH) {
  return lastDays(date, n).map((d) => computeHealthScore(symptoms || [], entries || {}, getDateKey(d), trackingMode).score);
}

/**
 * Wellbeing per day as a percent: the mean of that day's wellbeing ratings (0 absent to 5
 * excellent) over 5. Null where nothing was rated. Separate from the health score, which is
 * symptoms only.
 */
export function wellbeingMonth(symptoms, entries, trackingMode, date = new Date(), n = MONTH) {
  const items = (symptoms || []).filter((s) => s.active && isWellbeing(s));
  return lastDays(date, n).map((d) => {
    const key = getDateKey(d);
    const vals = items.map((s) => getDailyValue(entries || {}, key, s.id, trackingMode)).filter((v) => v != null && v >= 0);
    return vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length / 5) * 100) : null;
  });
}

/**
 * The average of the last 7 days of a 30-day series (days with nothing skipped), and the
 * average of the 23 days before them to compare against. Null where too little is there.
 */
export function weekAverage(series) {
  const s = series || [];
  const week = s.slice(-7).filter((v) => v != null);
  const before = s.slice(0, -7).filter((v) => v != null);
  return { avg: mean(week), days: week.length, usual: before.length >= 5 ? mean(before) : null };
}

/**
 * Home's number for a daily series (oldest first) over the chosen span, and its change against the
 * span before: 1 = the latest day vs the day before (if the latest is empty, the latest value from
 * the past week, marked stale, with no change); 7 or 30 = the average of those days with anything
 * in them vs the same-length stretch before. Change is null when either side has nothing.
 */
export function spanValue(series, span) {
  const s = series || [];
  if (span === 1) {
    const last = s.length ? s[s.length - 1] : null;
    if (last != null) {
      const prev = s.length > 1 ? s[s.length - 2] : null;
      return { value: last, stale: false, change: prev == null ? null : last - prev };
    }
    const v = [...s.slice(-7)].reverse().find((x) => x != null);
    return { value: v ?? null, stale: v != null, change: null };
  }
  const value = mean(s.slice(-span).filter((v) => v != null));
  const before = mean(s.slice(-2 * span, -span).filter((v) => v != null));
  return { value, stale: false, change: value != null && before != null && s.length >= 2 * span ? value - before : null };
}

/**
 * Share of each day's due supplements that were taken. A day with nothing taken reads as not
 * tracked (null) rather than 0%, so a missed log or this morning doesn't crash the line.
 * Uses today's list and schedules for every day; the line is a trend, not a ledger.
 */
export function protocolMonth(stackItems, stackEntries, date = new Date()) {
  const active = (stackItems || []).filter((i) => i.active);
  return lastDays(date).map((d) => {
    const key = getDateKey(d);
    const due = active.filter((i) => isScheduledForDate(i.schedule, d));
    const taken = due.filter((i) => stackEntries?.[`${key}-${i.id}`]).length;
    return due.length && taken ? Math.round((taken / due.length) * 100) : null;
  });
}

/** Garmin sleep score per night, ending at the latest night Garmin has (or today). */
export function sleepMonth(days, date = new Date(), n = MONTH) {
  const byDate = new Map((days || []).filter((d) => d?.date).map((d) => [d.date, d.sleepScore ?? null]));
  const latest = [...byDate.keys()].sort().pop();
  const end = latest && latest < getDateKey(date) ? new Date(`${latest}T12:00:00`) : date;
  return lastDays(end, n).map((d) => byDate.get(getDateKey(d)) ?? null);
}

/**
 * A smoothed area under `values` in a 100×100 box: the curve runs between y = top (the highest
 * value) and y = bottom (the lowest). Values are averaged over 3 days, gaps bridged straight and
 * held flat at the ends, then drawn as a Catmull-Rom curve. An empty last day (today) is dropped so the curve reaches the edge. Returns { line, area } or null with fewer than two values.
 */
export function trendPaths(series, top = 55, bottom = 90) {
  // Today with nothing logged yet is dropped, so the curve stretches to the right edge instead of
  // stopping short and looking cut off.
  const values = series.length > 2 && series[series.length - 1] == null ? series.slice(0, -1) : series;
  const n = values.length;
  const known = values.map((v, i) => [i, v]).filter(([, v]) => v != null);
  if (known.length < 2) return null;
  const filled = values.map((v, i) => {
    if (v != null) return v;
    const a = [...known].reverse().find(([k]) => k < i), b = known.find(([k]) => k > i);
    if (!a) return b[1];
    if (!b) return a[1];
    return a[1] + ((b[1] - a[1]) * (i - a[0])) / (b[0] - a[0]);
  });
  // Days before the first value or after the last hold the nearest value flat, so the curve
  // always spans the full tile width.
  const smooth = filled.map((_, i) => {
    const w = filled.slice(Math.max(0, i - 1), Math.min(n - 1, i + 1) + 1);
    return w.reduce((s, x) => s + x, 0) / w.length;
  });
  const lo = Math.min(...smooth) - 4, hi = Math.max(...smooth) + 2;
  const pts = smooth.map((v, j) => [(j / (n - 1)) * 100, top + ((hi - v) / (hi - lo)) * (bottom - top)]);
  const f = (x) => x.toFixed(2);
  let line = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    line += ` C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  const area = `${line} L${f(pts[pts.length - 1][0])} 100 L${f(pts[0][0])} 100 Z`;
  return { line, area };
}

const DURATION = SLEEP_METRICS.find((m) => m.key === 'duration');

/** The latest night Garmin has: its date, minutes asleep and sleep score, or null. */
export function lastSleep(days) {
  const row = (days || []).filter((d) => d?.date).sort((a, b) => a.date.localeCompare(b.date)).pop();
  if (!row) return null;
  const min = (s) => Math.round((s || 0) / 60);
  return {
    date: row.date, minutes: valueForRow(DURATION, row), score: row.sleepScore ?? null,
    stages: { deep: min(row.deepSleepSeconds), light: min(row.lightSleepSeconds), rem: min(row.remSleepSeconds) },
  };
}

export const formatMinutes = (m) => (m == null ? null : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`);

/** The last reading, the top number of the last 7 readings oldest first, and its category. */
export function bpTrend(records) {
  const last = lastRecord(records);
  if (!last) return null;
  const recent = Object.keys(records).filter((k) => Number.isFinite(records[k]?.sys)).sort().slice(-7).map((k) => records[k].sys);
  return { sys: last.sys, dia: last.dia, time: last.time, category: bpCategory(last), points: recent };
}

/** An SVG path through `values` (nulls skipped) across a w×h box, or '' with fewer than two. */
export function sparkPath(values, w = 120, h = 24, pad = 2) {
  const pts = values.map((v, i) => [i, v]).filter(([, v]) => v != null);
  if (pts.length < 2) return '';
  const vs = pts.map(([, v]) => v), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
  const x = (i) => pad + (i / Math.max(1, values.length - 1)) * (w - pad * 2);
  const y = (v) => pad + (1 - (v - lo) / span) * (h - pad * 2);
  return pts.map(([i, v], n) => `${n ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
}

/** For each of the last 30 days (oldest first), whether it falls inside a flare period. */
export function flareMonth(periods, date = new Date()) {
  return lastDays(date).map((d) => {
    const key = getDateKey(d);
    return (periods || []).some((p) => key >= p.start && key <= p.end);
  });
}

/**
 * Home's snapshot chart in a 100×100 box (stretched to fit, so strokes should be non-scaling):
 * one point per day across the full width, health 40-100% bottom to top (lower if a day dips
 * under 40). Gaps are bridged straight and held flat at the ends; each day joins the next with a
 * flat-tangent curve, which never overshoots a day's real value. Flare days come back as x-ranges
 * merged into runs, so the shading has no seams. Returns null with fewer than two scores.
 */
export function snapshotChart(values, flares = [], usual = null) {
  const n = values.length;
  const known = values.map((v, i) => [i, v]).filter(([, v]) => v != null);
  if (n < 2 || known.length < 2) return null;
  const filled = values.map((v, i) => {
    if (v != null) return v;
    const a = [...known].reverse().find(([k]) => k < i), b = known.find(([k]) => k > i);
    if (!a) return b[1];
    if (!b) return a[1];
    return a[1] + ((b[1] - a[1]) * (i - a[0])) / (b[0] - a[0]);
  });
  // Each graph fits its own range (plus a 10-point margin, usual line included), so a low
  // Wellbeing line uses the whole card and its flare shading stays visible.
  const span = usual == null ? filled : [...filled, usual];
  const lo = Math.max(0, Math.floor(Math.min(...span) / 10) * 10 - 10);
  const hi = Math.min(100, Math.ceil(Math.max(...span) / 10) * 10 + 10);
  const y = (v) => ((hi - v) / (hi - lo)) * 100;
  const pts = filled.map((v, i) => [(i / (n - 1)) * 100, y(v)]);
  const f = (x) => x.toFixed(2);
  let line = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 1; i < n; i += 1) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], mx = (x0 + x1) / 2;
    line += ` C${f(mx)} ${f(y0)} ${f(mx)} ${f(y1)} ${f(x1)} ${f(y1)}`;
  }
  const area = `${line} L100 100 L0 100 Z`;
  const step = 100 / (n - 1);
  const runs = [];
  flares.forEach((on, i) => {
    if (!on) return;
    const x0 = Math.max(0, pts[i][0] - step / 2), x1 = Math.min(100, pts[i][0] + step / 2);
    const last = runs[runs.length - 1];
    // top = highest point of the line over the run (its neighbours too, since the curve
    // eases into them), where the flare shading starts
    const top = Math.min(pts[i][1], pts[Math.max(0, i - 1)][1], pts[Math.min(n - 1, i + 1)][1]);
    if (last && Math.abs(last.x1 - x0) < 0.01) { last.x1 = x1; last.top = Math.min(last.top, top); } else runs.push({ x0, x1, top });
  });
  return { line, area, flares: runs, usualY: usual == null ? null : y(usual) };
}
