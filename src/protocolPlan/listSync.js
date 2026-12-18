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

// The start the definition should have for this plan item, or null to leave it alone. Only future starts
// are synced, so a running item's past days never change; pulled back, never earlier than the day the
// definition was made, so days before it don't turn into missed doses.
export const syncedStart = (def, planItem, todayKey) => {
  if (!def || !planItem || planItem.deleted || def.deletedAt) return null;
  if (planItem.linked?.kind !== 'supplement' || planItem.linked.id !== def.id) return null;
  if (!planItem.startDate || phaseOf(planItem, todayKey) === 'ended') return null;
  const cur = def.schedule?.startDate || null;
  let want;
  if (planItem.startDate > todayKey) want = planItem.startDate;     // not started yet: off the list until then
  else if (cur && cur > todayKey) {                                  // pulled back to today or earlier: on now
    const made = createdKey(def);
    want = made && made > planItem.startDate ? made : planItem.startDate;
  } else return null;                                                // running: past days are left as they were
  return cur === want ? null : want;
};

// [{ id, schedule }] for every supplement whose schedule start is out of step with its plan
export const scheduleFixes = (stackItems, planItems, todayKey) => {
  const defs = new Map((stackItems || []).map((d) => [d.id, d]));
  const out = [];
  for (const p of planItems || []) {
    const def = p?.linked?.kind === 'supplement' ? defs.get(p.linked.id) : null;
    const start = syncedStart(def, p, todayKey);
    if (start) out.push({ id: def.id, schedule: { ...(def.schedule || { type: 'daily' }), startDate: start } });
  }
  return out;
};

// A plan item linked to a supplement that is hidden or deleted, while another live, shown supplement
// carries this plan item (planItemId): link the plan to the one actually on the list. Old flows could
// leave copies behind, and then the plan said "hidden" for something on Pills.
export const relinks = (stackItems, planItems) => {
  const out = [];
  const defs = new Map((stackItems || []).map((d) => [d.id, d]));
  for (const p of planItems || []) {
    if (!p || p.deleted || p.linked?.kind !== 'supplement') continue;
    const cur = defs.get(p.linked.id);
    if (cur && !cur.deletedAt && cur.active !== false) continue;
    const live = (stackItems || []).find((d) => d.planItemId === p.itemId && !d.deletedAt && d.active !== false && d.id !== p.linked.id);
    if (live) out.push({ itemId: p.itemId, linked: { kind: 'supplement', id: live.id } });
  }
  return out;
};
