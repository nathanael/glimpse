// Keeps a plan-linked supplement's own schedule in step with its plan dates, whatever changed them
// (phone Plan form, desktop drag, the item's Edit page, a plan revision from the MCP). The list and the
// check-in then follow from the schedule alone: a start moved into the future takes it off Pills until
// that day and it comes back on its own; a start moved earlier puts it on now. Every-N-days counts
// from the start.
import { getDateKey } from '../utils/helpers';
import { phaseOf } from './plan';

const createdKey = (def) => {
  const created = (def.history || []).find((h) => h.type === 'created');
  return created?.timestamp ? getDateKey(new Date(created.timestamp)) : null;
};

// The schedule the definition should have for this plan item, or null to leave it alone.
//  - not begun yet, start in the future: its start moves to the plan start
//  - running, start moved into the future (Delay start): a pause from today until then, so its past
//    days stay as they were; it comes back by itself on the new start
//  - start pulled back to today or earlier: on now (a future start comes back to the plan start, never
//    before the day the definition was made; an ongoing pause ends)
export const syncedSchedule = (def, planItem, todayKey) => {
  if (!def || !planItem || planItem.deleted || def.deletedAt) return null;
  if (planItem.linked?.kind !== 'supplement' || planItem.linked.id !== def.id) return null;
  if (!planItem.startDate || phaseOf(planItem, todayKey) === 'ended') return null;
  const cur = def.schedule || { type: 'daily' };
  const start = cur.startDate || null;
  const made = createdKey(def);
  const begun = (start && start < todayKey) || (!start && made && made < todayKey);
  const { pausedFrom, pausedUntil, ...plain } = cur;
  let want;
  if (planItem.startDate > todayKey) {
    want = begun
      ? { ...plain, pausedFrom: pausedUntil && pausedFrom ? pausedFrom : todayKey, pausedUntil: planItem.startDate }
      : { ...plain, startDate: planItem.startDate };
  } else if (start && start > todayKey) {
    want = { ...plain, startDate: made && made > planItem.startDate ? made : planItem.startDate };
  } else if (pausedUntil && pausedUntil > todayKey) {
    want = plain;
  } else return null;
  return JSON.stringify(want) === JSON.stringify(cur) ? null : want;
};

// [{ id, schedule }] for every supplement whose schedule is out of step with its plan
export const scheduleFixes = (stackItems, planItems, todayKey) => {
  const defs = new Map((stackItems || []).map((d) => [d.id, d]));
  const out = [];
  for (const p of planItems || []) {
    const def = p?.linked?.kind === 'supplement' ? defs.get(p.linked.id) : null;
    const schedule = syncedSchedule(def, p, todayKey);
    if (schedule) out.push({ id: def.id, schedule });
  }
  return out;
};

// A plan item with no link, or linked to a supplement that is hidden or deleted, while another live, shown supplement
// carries this plan item (planItemId): link the plan to the one actually on the list. Old flows could
// leave copies behind, and then the plan said "hidden" for something on Pills.
export const relinks = (stackItems, planItems) => {
  const out = [];
  const defs = new Map((stackItems || []).map((d) => [d.id, d]));
  for (const p of planItems || []) {
    if (!p || p.deleted) continue;
    // Never linked (the link write was lost, e.g. PHGG pinch step-up), but a live supplement was made
    // for it: link that one, so its plan dates drive its schedule
    if (!p.linked && p.kind === 'supplement') {
      const made = (stackItems || []).find((d) => d.planItemId === p.itemId && !d.deletedAt && d.active !== false);
      if (made) out.push({ itemId: p.itemId, linked: { kind: 'supplement', id: made.id } });
      continue;
    }
    if (p.linked?.kind !== 'supplement') continue;
    const cur = defs.get(p.linked.id);
    if (cur && !cur.deletedAt && cur.active !== false) continue;
    const live = (stackItems || []).find((d) => d.planItemId === p.itemId && !d.deletedAt && d.active !== false && d.id !== p.linked.id);
    if (live) out.push({ itemId: p.itemId, linked: { kind: 'supplement', id: live.id } });
  }
  return out;
};
