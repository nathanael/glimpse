// Planned dose changes. A plan item's `dose` is its dose from the start; `doseSteps` [{ date, dose }]
// are the doses from those days on (up or down: a ramp, a taper, any size). The linked supplement's
// usual dose follows: on a step's day the app sets it once (doseFix), so a dose changed by hand
// afterwards stays until the next step.
import { addDaysKey, daysBetween, phaseOf } from './plan';

const num = (v) => (v === '' || v === null || v === undefined ? NaN : Number(v));

// Valid steps, by date, one per day (the later entry wins)
export const stepsOf = (item) => {
  const byDate = new Map();
  for (const s of Array.isArray(item?.doseSteps) ? item.doseSteps : []) {
    if (s && typeof s.date === 'string' && Number.isFinite(num(s.dose))) byDate.set(s.date, { date: s.date, dose: num(s.dose) });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
};
export const hasSteps = (item) => stepsOf(item).length > 0;

// The dose on a day: the last step on or before it, else the starting dose. `prev` is the dose before it.
export const doseOn = (item, dayKey) => {
  let cur = { date: null, dose: item?.dose ?? null, prev: null };
  for (const s of stepsOf(item)) if (s.date <= dayKey) cur = { date: s.date, dose: s.dose, prev: cur.dose };
  return cur;
};
export const nextStep = (item, dayKey) => {
  const cur = doseOn(item, dayKey);
  const s = stepsOf(item).find((x) => x.date > dayKey);
  return s ? { ...s, up: num(s.dose) > num(cur.dose) } : null;
};

// Changing "the dose" by hand while steps exist changes the dose in force today
export const setDoseNow = (item, dose, todayKey) => {
  const cur = doseOn(item, todayKey);
  if (!cur.date) return { dose };
  return { doseSteps: stepsOf(item).map((s) => (s.date === cur.date ? { ...s, dose } : s)) };
};

// Editor rows: the starting dose, then each change. Back to plan fields; changes need a date and a dose.
export const stepRows = (item, startDose) => [{ date: null, dose: item?.dose ?? startDose ?? '' }, ...stepsOf(item)]
  .map((r) => ({ ...r, dose: r.dose === null || r.dose === undefined ? '' : String(r.dose) }));
export const fromRows = (rows, startDate) => {
  const [first, ...rest] = rows;
  const d = num(first?.dose);
  const doseSteps = stepsOf({ doseSteps: rest.filter((r) => r.date && (!startDate || r.date > startDate)) });
  return { dose: Number.isFinite(d) ? d : null, doseSteps };
};
// A new change: two weeks after the last one (or a week from today), at the same dose
export const newStep = (rows, todayKey) => {
  const last = [...rows].reverse().find((r) => r.date);
  const from = last && last.date >= todayKey ? last.date : todayKey;
  return { date: addDaysKey(from, last && last.date >= todayKey ? 14 : 7), dose: rows[rows.length - 1]?.dose ?? '' };
};

// The supplement fields to set when today reaches a step it hasn't had yet, or null
export const doseFix = (def, plan, todayKey) => {
  if (!def || !plan || plan.deleted || def.deletedAt) return null;
  if (plan.linked?.kind !== 'supplement' || plan.linked.id !== def.id) return null;
  if (phaseOf(plan, todayKey) === 'ended') return null;
  const cur = doseOn(plan, todayKey);
  if (!cur.date || def.doseStep === cur.date) return null;
  return { defaultDose: cur.dose, ...(plan.unit ? { unit: plan.unit } : {}), doseStep: cur.date, doseWas: cur.prev ?? null };
};
export const doseFixes = (stackItems, planItems, todayKey) => {
  const defs = new Map((stackItems || []).map((d) => [d.id, d]));
  const out = [];
  for (const p of planItems || []) {
    const def = p?.linked?.kind === 'supplement' ? defs.get(p.linked.id) : null;
    const fix = doseFix(def, p, todayKey);
    if (fix) out.push({ id: def.id, fix });
  }
  return out;
};

// For three days after a step, Pills says what the dose was: { was, up } or null
export const doseNews = (def, dayKey, days = 3) => {
  if (!def?.doseStep || !Number.isFinite(num(def.doseWas)) || dayKey < def.doseStep) return null;
  if (daysBetween(def.doseStep, dayKey) >= days || num(def.doseWas) === num(def.defaultDose)) return null;
  return { was: num(def.doseWas), up: num(def.defaultDose) > num(def.doseWas) };
};

const short = (key) => new Date(`${key}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const fmtN = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000));
// "↑ 200 mg Jan 21": the next change, for plan rows
export const nextStepText = (item, todayKey) => {
  const s = nextStep(item, todayKey);
  return s ? `${s.up ? '↑' : '↓'} ${fmtN(s.dose)}${item.unit ? ` ${item.unit}` : ''} ${short(s.date)}` : null;
};
// "100 → 300 mg": first and last dose
export const rangeText = (item) => {
  const steps = stepsOf(item);
  if (!steps.length) return null;
  return `${fmtN(num(item.dose) || 0)} → ${fmtN(steps[steps.length - 1].dose)}${item.unit ? ` ${item.unit}` : ''}`;
};

// Copying a day's doses to the next (prefill, Match yesterday): across a step, the old dose becomes the new one
export const carriedDose = (def, dose, fromKey, toKey) => (
  def?.doseStep && def.doseStep > fromKey && def.doseStep <= toKey && num(dose) === num(def.doseWas)
    ? def.defaultDose : dose
);

// The supplement fields for a plan's doses as they stand today (after editing the changes)
export const defDoseNow = (plan, todayKey) => {
  const cur = doseOn(plan, todayKey);
  return { defaultDose: num(cur.dose) || 0, doseStep: cur.date, doseWas: cur.date ? cur.prev : null };
};
