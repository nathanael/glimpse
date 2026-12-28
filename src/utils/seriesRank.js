// Ranking for the phone Progress "Add to chart" page: what to show first on each tab, what to fold
// away, and the 30 values behind each row's little trend line.
import { getDailyValue } from './chartHelpers';
import { isWellbeing } from './wellbeing';

export const RANK_DAYS = 30;
// A symptom averaging under this over the last 30 days goes under "Barely there"
export const QUIET_BELOW = 0.5;
// ...or rated on fewer days than this (one bad day shouldn't top the list)
export const MIN_DAYS = 3;

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// The last `n` days ending on todayStr, oldest first
export function lastDays(todayStr, n = RANK_DAYS) {
  const end = new Date(`${todayStr}T12:00:00`);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(end);
    d.setDate(end.getDate() - (n - 1 - i));
    return ymd(d);
  });
}

const byName = (a, b) => a.name.localeCompare(b.name);

// Supplements: the ones on the list (not hidden) first, most days taken on top; hidden ones fold away.
// `values` = that day's dose (null when not taken), for the row's bars.
export function rankSupplements(items, stackEntries, dates) {
  const rows = (items || []).map((item) => {
    const values = dates.map((d) => {
      const e = stackEntries?.[`${d}-${item.id}`];
      if (!e?.taken) return null;
      const dose = Number(e.dose) || Number(item.defaultDose) || 1;
      return isFinite(dose) ? dose : 1;
    });
    return { item, values, days: values.filter((v) => v !== null).length };
  });
  const byDays = (a, b) => b.days - a.days || byName(a.item, b.item);
  return {
    top: rows.filter((r) => r.item.active !== false).sort(byDays),
    rest: rows.filter((r) => r.item.active === false).sort(byDays),
  };
}

// Symptoms (and wellbeing): `values` = that day's level (null when not rated).
// Symptoms: highest 30-day average first; ones averaging under QUIET_BELOW, or rated on under MIN_DAYS days, fold away.
// Wellbeing: most often rated first, nothing folded but hidden ones (there are only a few).
export function rankSymptoms(symptoms, entries, dates, trackingMode, wellbeing = false) {
  const rows = (symptoms || [])
    .filter((s) => isWellbeing(s) === wellbeing)
    .map((item) => {
      const values = dates.map((d) => {
        const v = getDailyValue(entries || {}, d, item.id, trackingMode);
        return v === null || v === undefined || v < 0 ? null : v;
      });
      const got = values.filter((v) => v !== null);
      const avg = got.length ? got.reduce((a, b) => a + b, 0) / got.length : null;
      return { item, values, days: got.length, avg };
    });
  // Hidden ones (off the list, history kept) fold away on their own, by name
  const hidden = rows.filter((r) => r.item.active === false).sort((a, b) => byName(a.item, b.item));
  const shown = rows.filter((r) => r.item.active !== false);
  if (wellbeing) {
    return { top: shown.sort((a, b) => b.days - a.days || byName(a.item, b.item)), rest: [], hidden };
  }
  const loud = (r) => r.avg !== null && r.days >= MIN_DAYS && r.avg >= QUIET_BELOW;
  return {
    top: shown.filter(loud).sort((a, b) => b.avg - a.avg || byName(a.item, b.item)),
    rest: shown.filter((r) => !loud(r)).sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1) || byName(a.item, b.item)),
    hidden,
  };
}

// Search: name or subtext contains the text (any case)
export function matches(item, q) {
  if (!q) return true;
  const s = q.trim().toLowerCase();
  return item.name.toLowerCase().includes(s) || (item.description || '').toLowerCase().includes(s);
}
