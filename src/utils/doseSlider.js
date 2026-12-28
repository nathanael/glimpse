// Dose math for the drag-to-dose rows on Pills: a range from one step to double the usual dose, in
// even steps of about 10% of it (a round 1, 2, 2.5 or 5 × a power of ten that lands on the usual
// dose where one does), with pills, capsules and drops in halves or whole ones. Past either end of
// the range is the "other dose" zone, where letting go asks for a typed amount.

import { nameScore } from './fuzzyMatch';
import { FIRST_DOSE, isSpoon, spoonStep, fmtSpoon } from './units';

// Units counted one by one (any spelling people use), so their doses move in halves or wholes
const COUNT_UNITS = new Set(['cap', 'caps', 'capsule', 'capsules', 'tab', 'tabs', 'tablet', 'tablets', 'softgel', 'softgels', 'pill', 'pills', 'drop', 'drops']);
export const isCount = (unit) => COUNT_UNITS.has(String(unit || '').toLowerCase());

// At most this many stops between one step and double the usual dose
const MAX_STOPS = 24;
const ROUND = [];
for (let e = -4; e <= 6; e++) for (const c of [1, 2, 2.5, 5]) ROUND.push(Number((c * 10 ** e).toPrecision(6)));

/** The step for a dose: about 10% of it, preferring one the usual dose is a whole number of. */
export const niceStep = (usual, unit) => {
  if (!(usual > 0)) return 1;
  if (isCount(unit)) return usual % 1 || usual < 2 ? 0.5 : 1;
  const x = usual * 0.1;
  const by = (a, b) => Math.abs(Math.log(a / x)) - Math.abs(Math.log(b / x));
  const ok = ROUND.filter((s) => (usual * 2) / s <= MAX_STOPS + 1e-9);
  const lands = ok.filter((s) => s >= x / 2 && s <= x * 2 && Math.abs(usual / s - Math.round(usual / s)) < 1e-6);
  return (lands.length ? lands : ok).sort(by)[0];
};

// Teaspoons move in measuring-spoon steps (⅛, ¼ or ½ tsp) instead
export const doseRange = (usual, unit) => {
  if (isSpoon(unit)) {
    const step = spoonStep(usual);
    const min = Math.max(step, Math.round((usual * 0.1) / step) * step);
    return { step, min: Number(min.toPrecision(6)), max: usual * 2 };
  }
  const step = niceStep(usual, unit);
  return { step, min: Math.min(step, usual), max: usual * 2 };
};

// How far past an end the finger must go (as a share of the range) before it means "other dose"
export const OVER_ZONE = 0.15;

/**
 * Round doses the slider clicks into besides the usual one: at most two, at the finest round spacing
 * (1, 2.5 or 5 × a power of ten; whole numbers for capsules and drops; quarter, half or whole
 * spoons for teaspoons) that leaves no more than two. Points at the very ends of the range or right
 * next to the usual dose don't count, since they add a click without adding a choice. So 100 mg
 * clicks at 50 and 150, 5,000 IU at 2,500 and 7,500, 2 caps at 1 and 3.
 */
const MAX_SNAPS = 2;

export const snapPoints = (usual, unit) => {
  const { step, min, max } = doseRange(usual, unit);
  const spoon = isSpoon(unit);
  const whole = isCount(unit);
  const near = step * (spoon ? 1 : SNAP * 2);
  const spacings = [];
  if (spoon) spacings.push(0.25, 0.5, 1, 2, 5, 10);
  else {
    const lo = Math.log10(step * 2);
    for (let e = Math.floor(lo) - 1; e < Math.ceil(Math.log10(max)) + 2; e++) {
      for (const c of whole ? [1, 2, 5] : [1, 2.5, 5]) spacings.push(Number((c * 10 ** e).toPrecision(6)));
    }
  }
  for (const sp of spacings) {
    if (sp < step * 2 - 1e-9 || (whole && sp % 1)) continue;
    const pts = [];
    for (let k = Math.ceil(min / sp - 1e-9); k * sp <= max + 1e-9; k++) {
      const p = Number((k * sp).toPrecision(6));
      if (p <= min + 1e-9 || p >= max - 1e-9 || Math.abs(p - usual) < near) continue;
      pts.push(p);
    }
    if (pts.length <= MAX_SNAPS) return pts;
  }
  return [];
};

// How close (in steps) a round dose may sit to the usual one and still be marked
export const SNAP = 1.4;

/** The dose a drag lands on: { dose, over, snap } where over is 'hi' | 'lo' | null and snap says it landed on the usual dose or a round one. */
export const doseAt = (usual, raw, unit) => {
  const { step, min, max } = doseRange(usual, unit);
  const span = max - min;
  const over = raw > max + span * OVER_ZONE ? 'hi' : raw < min - span * OVER_ZONE ? 'lo' : null;
  const marks = [usual, ...snapPoints(usual, unit)];
  // Teaspoons: the round spoons click (a half-step zone) and never swallow the quarter beside them
  if (isSpoon(unit)) {
    let near = null, nd = Infinity;
    for (const p of marks) { const d = Math.abs(raw - p); if (d < nd) { nd = d; near = p; } }
    if (near != null && nd < step * 0.5) return { dose: near, over, snap: true };
  }
  // Otherwise every stop is an even step, plus the usual dose when it falls between two
  let v = Math.min(max, Math.max(min, Math.round(raw / step) * step));
  if (Math.abs(raw - usual) < Math.abs(raw - v)) v = usual;
  const dose = Number(v.toPrecision(6));
  return { dose, over, snap: marks.some((p) => Math.abs(p - dose) < 1e-9) };
};

/** Where a dose sits on the range, 0 to 1. */
export const dosePos = (usual, dose, unit) => {
  const { min, max } = doseRange(usual, unit);
  return Math.min(1, Math.max(0, (dose - min) / (max - min)));
};

export const fmtDose = (v, unit) => (isSpoon(unit) || (isCount(unit) && Number(v) % 0.5 === 0) ? fmtSpoon(v) : v >= 1000 ? Math.round(v).toLocaleString('en-US') : String(Number(Number(v).toFixed(2))));

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * The usual dose of each supplement: the median of every dose logged for it, else its default
 * dose, else a sensible first dose for its unit. Returns { [itemId]: { usual, count } }.
 */
export const usualDoses = (stackItems, stackEntries) => {
  const doses = {}, last = {};
  for (const e of Object.values(stackEntries || {})) {
    if (!e || !e.itemId || !e.taken) continue;
    (doses[e.itemId] ||= []).push(parseFloat(e.dose));
    // When it was last taken: the day, then the time within it (entries since v6.67.2 carry it)
    const when = e.date ? `${e.date}T${String(e.at || 0).padStart(15, '0')}` : '';
    if (when && !(last[e.itemId] >= when)) last[e.itemId] = when;
  }
  const out = {};
  for (const item of stackItems || []) {
    const logged = (doses[item.id] || []).filter((d) => d > 0);
    const usual = median(logged) || (parseFloat(item.defaultDose) > 0 ? parseFloat(item.defaultDose) : null) || FIRST_DOSE[item.unit] || 1;
    out[item.id] = { usual: Number(Number(usual).toPrecision(6)), count: (doses[item.id] || []).length, last: last[item.id] ? last[item.id].slice(0, 10) : null, lastAt: last[item.id] || null };
  }
  return out;
};

/**
 * Supplements to offer behind the Pills +: everything not due and not logged on this day, most
 * recently taken first, by day then time (never-taken ones last, by name); with a query, the closest names first.
 */
export const adHocChoices = (items, { usual, excludeIds, query = '', limit = 7 }) => {
  const pool = items.filter((i) => !excludeIds.has(i.id));
  const lastOf = (i) => usual[i.id]?.lastAt || usual[i.id]?.last || '';
  const freq = (i) => usual[i.id]?.count || 0;
  const q = query.trim();
  if (!q) return pool.sort((a, b) => lastOf(b).localeCompare(lastOf(a)) || a.name.localeCompare(b.name)).slice(0, limit);
  return pool
    .map((i) => ({ i, s: q.length < 2 ? (i.name.toLowerCase().split(/[^a-z0-9]+/).some((w) => w.startsWith(q.toLowerCase())) ? 0.9 : 0) : nameScore(q, i.name) }))
    .filter((x) => x.s >= 0.45)
    .sort((a, b) => b.s - a.s || freq(b.i) - freq(a.i))
    .slice(0, limit)
    .map((x) => x.i);
};
