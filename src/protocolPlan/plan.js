// Protocol plan: dated items (Nicole's recommendations, or Nate's own plans) written by the
// Glimpse Health MCP or in the app, kept in users/{uid}/protocolPlan/{itemId}. Pure helpers only.
//
// Item fields (MCP-owned): itemId, name, kind, dose, unit, frequency, startDate, endDate, condition,
//   reason, watchFor, source {type, date, link, title}, status (planned|active|ended), endReason,
//   outcome, author, createdAt, updatedAt, revision, revisions[].
// App-owned: ack {added, start, end} (ISO times Nate saw each alert), linked {kind, id} (the
//   supplement or factor it was added as).

export const KINDS = [
  { id: 'supplement', label: 'Supplement', color: '#8b5cf6' },
  { id: 'food', label: 'Food', color: '#f97316' },
  { id: 'intervention', label: 'Intervention', color: '#3b82f6' },
  { id: 'test', label: 'Test', color: '#14b8a6' },
];
// A food item with no dose is a diet phase ("Food guide Category 4"): something Nate is in for a
// while, tracked broadly on the Plan, never a daily habit to answer in the check-in.
export const isPhase = (item) => item?.kind === 'food' && (item.dose === undefined || item.dose === null || item.dose === '');
export const kindOf = (id) => KINDS.find((k) => k.id === id) || KINDS[0];

export const SOURCE_LABELS = {
  nicole_consult: 'Nicole · consultation',
  nicole_prescription: 'Nicole · prescription',
  nate: 'Your plan',
};

// upcoming → active → ended. Ending is explicit (status) or the planned end date passing.
export const phaseOf = (item, todayKey) => {
  if (!item) return 'ended';
  if (item.status === 'ended') return 'ended';
  if (item.endDate && item.endDate < todayKey) return 'ended';
  if (!item.startDate || item.startDate <= todayKey) return item.status === 'planned' && !item.startDate ? 'upcoming' : 'active';
  return 'upcoming';
};

const seenSince = (ackAt, changedAt) => !!ackAt && (!changedAt || ackAt >= changedAt);

// What Nate should be told on opening the app, most urgent first:
//   end     – an item he started has ended: stop it, and what to note
//   start   – an item starts today (or started while the app was closed)
//   added / updated – a new or revised upcoming item
export const pendingAlerts = (items, todayKey) => {
  const out = [];
  for (const item of items || []) {
    if (!item || item.deleted) continue;
    const ack = item.ack || {};
    const phase = phaseOf(item, todayKey);
    if (phase === 'ended') {
      if (!ack.end && (ack.start || item.linked)) out.push({ type: 'end', item });
    } else if (phase === 'active') {
      if (!ack.start) out.push({ type: 'start', item });
    } else if (item.author !== 'nate' && !seenSince(ack.added, item.updatedAt)) {
      out.push({ type: ack.added ? 'updated' : 'added', item });
    }
  }
  const rank = { end: 0, start: 1, updated: 2, added: 3 };
  return out.sort((a, b) => rank[a.type] - rank[b.type] || (a.item.startDate || '').localeCompare(b.item.startDate || ''));
};

// Date helpers on YYYY-MM-DD keys (local calendar days)
export const addDaysKey = (key, n) => {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};
export const daysBetween = (a, b) => {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
};

// Moving a start keeps the plan's length: the end moves by the same number of days. Returns the fields
// to save ({ startDate } alone when there is no end, or no old start to measure from).
export const shiftEnd = (end, oldStart, newStart) =>
  (end && oldStart && newStart ? addDaysKey(end, daysBetween(oldStart, newStart)) : end);
// Planned dose changes move with the course: same number of days as the start
const shiftSteps = (item, delta) => (Array.isArray(item.doseSteps) && item.doseSteps.length && delta
  ? { doseSteps: item.doseSteps.map((s) => ({ ...s, date: addDaysKey(s.date, delta) })) } : {});
export const moveStart = (item, startDate) => ({
  ...(item.endDate && item.startDate && startDate
    ? { startDate, endDate: shiftEnd(item.endDate, item.startDate, startDate) }
    : { startDate }),
  ...(item.startDate && startDate ? shiftSteps(item, daysBetween(item.startDate, startDate)) : {}),
});

// Timeline window: two weeks back to eight weeks ahead, widened to fit every non-ended item's start.
export const timelineRange = (items, todayKey, { back = 14, ahead = 56 } = {}) => {
  let from = addDaysKey(todayKey, -back);
  let to = addDaysKey(todayKey, ahead);
  for (const i of items || []) {
    if (i.startDate && i.startDate > to && phaseOf(i, todayKey) !== 'ended') to = addDaysKey(i.startDate, 7);
  }
  return { from, to, days: daysBetween(from, to) + 1 };
};

// A bar's position in the window as fractions [0..1]; open-ended items run to the edge.
export const barFor = (item, range) => {
  const start = item.startDate || range.from;
  const end = item.status === 'ended' && item.endedOn ? item.endedOn : item.endDate || (item.kind === 'test' ? start : null);
  const s = Math.max(0, daysBetween(range.from, start));
  const e = end ? Math.min(range.days, daysBetween(range.from, end) + 1) : range.days;
  if (e <= 0 || s >= range.days) return null;
  return { left: s / range.days, width: Math.max(e - s, 1) / range.days, open: !end, clippedLeft: daysBetween(range.from, start) < 0 };
};

export const doseText = (item) => {
  const dose = item.dose !== undefined && item.dose !== null && item.dose !== '' ? `${item.dose}${item.unit ? ` ${item.unit}` : ''}` : '';
  return [dose, item.frequency].filter(Boolean).join(' · ');
};

// Group for the list: active now, upcoming (soonest first), ended (latest first)
export const groupItems = (items, todayKey) => {
  const g = { active: [], upcoming: [], ended: [] };
  for (const i of items || []) if (!i.deleted) g[phaseOf(i, todayKey)].push(i);
  g.active.sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));
  g.upcoming.sort((a, b) => (a.startDate || '9').localeCompare(b.startDate || '9'));
  g.ended.sort((a, b) => (b.endedOn || b.endDate || '').localeCompare(a.endedOn || a.endDate || ''));
  return g;
};

// Supplement definition for "Add to my supplements"
export const stackItemFrom = (item, id, order, todayKey) => ({
  id, name: item.name, unit: item.unit || 'mg', defaultDose: Number(item.dose) || 0,
  description: '', notes: [item.reason, item.frequency].filter(Boolean).join(' · ').slice(0, 4000),
  schedule: { type: 'daily', startDate: item.startDate && item.startDate > todayKey ? item.startDate : todayKey },
  active: true, order, planItemId: item.itemId,
});
export const inputItemFrom = (item, id, order) => ({
  id, name: item.name, category: item.kind === 'food' ? 'food' : 'activity', active: true, order,
  description: '', notes: (item.reason || '').slice(0, 4000), verdict: 'testing', planItemId: item.itemId,
});

// Find an existing definition with the same name (case-insensitive) to link instead of duplicating
export const findByName = (list, name) => {
  const n = (name || '').trim().toLowerCase();
  return (list || []).find((i) => !i.deletedAt && (i.name || '').trim().toLowerCase() === n) || null;
};

// Nate's edits to an item Claude added live in `edits` (an app-owned field the connector can't
// overwrite), so moving a date in the app survives a later revision from the MCP. The app shows
// the edited values; `planned` keeps what the plan originally said for the detail panel.
export const EDITABLE = ['name', 'kind', 'dose', 'unit', 'frequency', 'startDate', 'endDate', 'condition', 'reason', 'watchFor', 'doseSteps'];
const same = (a, b) => (a ?? null) === (b ?? null) || (typeof a === 'object' && JSON.stringify(a ?? null) === JSON.stringify(b ?? null));
export const applyEdits = (item) => {
  if (!item?.edits || item.author === 'nate') return item;
  const planned = {};
  for (const k of Object.keys(item.edits)) if (EDITABLE.includes(k) && !same(item.edits[k], item[k])) planned[k] = item[k] ?? null;
  return { ...item, ...item.edits, planned };
};
// Only the fields that differ from the original become edits; a field set back to the original drops out.
export const editsFor = (raw, fields) => {
  const edits = { ...(raw.edits || {}) };
  for (const k of EDITABLE) {
    if (!(k in fields)) continue;
    if (same(fields[k], raw[k])) delete edits[k];
    else edits[k] = fields[k] ?? null;
  }
  return edits;
};

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const scheduleText = (s) => {
  if (!s || s.type === 'daily') return 'daily';
  if (s.type === 'days') return (s.days || []).map((d) => DAY_NAMES[d]).join(', ');
  if (s.type === 'interval') return `every ${s.interval} days`;
  return '';
};
export const listItemId = (defId) => `list-${defId}`;

// Every supplement on the list that no running or upcoming plan item covers, shown as a plan row so the
// planner holds the whole regimen. A plan item that ended or was removed doesn't cover it: if it's still
// on the list, Nate is still taking it. It becomes a real plan item (author 'nate', already linked and
// seen) the first time Nate moves or edits it.
export const listRows = (stackItems, planItems, todayKey) => {
  const all = planItems || [];
  const live = (p) => p && !p.deleted && phaseOf(applyEdits(p), todayKey) !== 'ended';
  const covered = new Set();
  const lastEnd = new Map();
  for (const p of all) {
    if (p.linked?.kind !== 'supplement' || !p.linked.id) continue;
    if (live(p)) { covered.add(p.linked.id); continue; }
    const e = p.deleted ? null : (p.endedOn || applyEdits(p).endDate);
    if (e && e > (lastEnd.get(p.linked.id) || '')) lastEnd.set(p.linked.id, e);
  }
  const ids = new Set(all.map((p) => p.itemId));
  return (stackItems || [])
    .filter((s) => s && !s.deletedAt && s.active !== false && !covered.has(s.id)
      && !(s.planItemId && all.some((p) => p.itemId === s.planItemId && live(p))))
    .map((s) => {
      const created = s.history?.find((h) => h.type === 'created')?.timestamp?.slice(0, 10);
      let startDate = s.schedule?.startDate || created || null;
      // After an earlier course on the plan, this one runs from the day after it ended
      const prev = lastEnd.get(s.id);
      if (prev && prev < todayKey && (!startDate || startDate <= prev)) startDate = addDaysKey(prev, 1);
      // A removed or ended row may already hold the list id; a new course gets its own
      const itemId = ids.has(listItemId(s.id)) ? `${listItemId(s.id)}-${todayKey}` : listItemId(s.id);
      return {
        itemId, name: s.name, kind: 'supplement',
        dose: s.defaultDose || null, unit: s.unit || null, frequency: scheduleText(s.schedule) || null,
        startDate, endDate: null,
        reason: s.notes || s.description || null, author: 'nate', source: { type: 'nate' }, status: 'active',
        linked: { kind: 'supplement', id: s.id }, fromList: true,
      };
    });
};

// Dragging a bar: 'move' shifts both dates, 'start' and 'end' move one edge (never past the other).
export const dragDates = (item, mode, delta, todayKey, fallbackEnd = null) => {
  const start = item.startDate || todayKey;
  const end = item.endDate || null;
  if (!delta) return null;
  if (mode === 'move') return { startDate: addDaysKey(start, delta), endDate: end ? addDaysKey(end, delta) : null, ...shiftSteps(item, delta) };
  if (mode === 'start') {
    const s = addDaysKey(start, delta);
    return { startDate: end && s > end ? end : s, endDate: end };
  }
  const base = end || (item.kind === 'test' ? start : fallbackEnd);
  if (!base) return null;
  const e = addDaysKey(base, delta);
  return { startDate: start, endDate: e < start ? start : e };
};

// Rows for the plan, grouped the way the practitioner wrote the plan when the items say so
// (source.section, source.order, written by the MCP), then Nate's own items, then the rest of his
// list. Without sections it falls back to Active now / Upcoming / Ended.
export const planSections = (items, todayKey) => {
  const all = (items || []).filter((i) => i && !i.deleted);
  const withSection = all.filter((i) => i.source?.section);
  if (!withSection.length) {
    const g = groupItems(all, todayKey);
    return [['Active now', g.active], ['Upcoming', g.upcoming], ['Ended', g.ended]].filter(([, l]) => l.length);
  }
  const ord = (i) => (Number.isFinite(i.source?.order) ? i.source.order : 999);
  const bySection = new Map();
  for (const i of withSection) {
    const s = i.source.section;
    if (!bySection.has(s)) bySection.set(s, []);
    bySection.get(s).push(i);
  }
  const sections = [...bySection.entries()]
    .map(([title, list]) => [title, list.sort((a, b) => ord(a) - ord(b) || (a.startDate || '').localeCompare(b.startDate || ''))])
    .sort((a, b) => Math.min(...a[1].map(ord)) - Math.min(...b[1].map(ord)));
  const byStart = (a, b) => (a.startDate || '').localeCompare(b.startDate || '');
  const rest = all.filter((i) => !i.source?.section);
  const own = rest.filter((i) => !i.fromList).sort(byStart);
  const list = rest.filter((i) => i.fromList).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  return [...sections, ['Your own plan', own], ['Also on your list', list]].filter(([, l]) => l.length);
};

// When a linked supplement was taken before the plan's start, the date it really started
export const takingSince = (item, def) => {
  if (!def || !item.startDate) return null;
  const since = def.schedule?.startDate || def.history?.find((h) => h.type === 'created')?.timestamp?.slice(0, 10);
  return since && since < item.startDate ? since : null;
};

// ---- One protocol: the plan and the lists seen together ----

// Everything the Timeline shows: plan items (with "taking since" where the supplement predates
// the plan) plus a row for each listed supplement no plan item covers.
export const planItemsView = (planItems, stackItems, todayKey) => {
  const all = planItems || [];
  // Removed items still count as covering their supplement, so a removed row stays removed
  const defs = new Map((stackItems || []).map((d) => [d.id, d]));
  const withSince = all.filter((i) => !i.deleted).map((i) => {
    const since = i.linked?.kind === 'supplement' ? takingSince(i, defs.get(i.linked.id)) : null;
    return since ? { ...i, since } : i;
  });
  return [...withSince, ...listRows(stackItems, all, todayKey)];
};

// The plan entry behind a supplement or factor on the list: the one still running or upcoming.
// With includeEnded, falls back to the course that ended most recently (for a hidden item's panel).
export const planForDef = (view, kind, id, todayKey, { includeEnded = false } = {}) => {
  const mine = (view || []).filter((p) => p.linked?.kind === kind && p.linked.id === id);
  const live = mine.find((p) => phaseOf(p, todayKey) !== 'ended');
  if (live || !includeEnded) return live || null;
  return mine.sort((a, b) => (b.endedOn || b.endDate || '').localeCompare(a.endedOn || a.endDate || ''))[0] || null;
};

// What is selected in the Protocol tab, from either view: { kind, id } (a list item) or { planId }
export const resolveSelection = (sel, { stackItems, inputItems, view, todayKey }) => {
  if (!sel) return null;
  const find = (kind, id) => (kind === 'factor' ? inputItems : stackItems)?.find((d) => d.id === id && !d.deletedAt) || null;
  if (sel.planId) {
    const plan = (view || []).find((p) => p.itemId === sel.planId);
    if (!plan) return null;
    const def = plan.linked?.id ? find(plan.linked.kind, plan.linked.id) : null;
    return { def, kind: def ? plan.linked.kind : null, plan };
  }
  const def = find(sel.kind, sel.id);
  if (!def) return null;
  return { def, kind: sel.kind, plan: planForDef(view, sel.kind, sel.id, todayKey, { includeEnded: def.active === false }) };
};

// The small label on a checklist row that came from a plan: who prescribed it and until when
export const planTag = (plan) => {
  if (!plan || plan.fromList) return null;
  const who = (SOURCE_LABELS[plan.source?.type] || '').startsWith('Nicole') ? 'Nicole' : '';
  const until = plan.endDate ? `until ${new Date(`${plan.endDate}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : '';
  return [who, until].filter(Boolean).join(' · ') || null;
};

// Phone list row: how far along an item is (0-1, or null with no end) and its short status words.
// Active: "8 days left" / "12 wks left" / "Last day" / "Ongoing"; upcoming: "Starts tomorrow" /
// "Starts Wed" / "Starts Jan 3" / "No start date"; ended: "Ended Dec 4".
const shortDay = (key) => new Date(`${key}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
export const planProgress = (item, todayKey) => {
  const phase = phaseOf(item, todayKey);
  if (phase === 'ended') {
    const end = item.endedOn || item.endDate;
    return { phase, frac: null, label: end ? `Ended ${shortDay(end)}` : 'Ended' };
  }
  if (phase === 'upcoming') {
    if (!item.startDate) return { phase, frac: null, label: 'No start date' };
    const n = daysBetween(todayKey, item.startDate);
    const label = n === 1 ? 'Starts tomorrow'
      : n < 7 ? `Starts ${new Date(`${item.startDate}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' })}`
        : `Starts ${shortDay(item.startDate)}`;
    return { phase, frac: null, label };
  }
  if (!item.endDate) return { phase, frac: null, label: 'Ongoing' };
  const left = daysBetween(todayKey, item.endDate);
  const total = item.startDate ? daysBetween(item.startDate, item.endDate) + 1 : null;
  const frac = total ? Math.min(1, Math.max(0, (daysBetween(item.startDate, todayKey) + 1) / total)) : null;
  const label = left <= 0 ? 'Last day' : left < 14 ? `${left} day${left === 1 ? '' : 's'} left` : `${Math.round(left / 7)} wks left`;
  return { phase, frac, label };
};

// Phone list order: what ends soonest first (open-ended last); upcoming soonest first; ended latest first
export const phoneGroups = (items, todayKey) => {
  const g = groupItems(items, todayKey);
  const endKey = (i) => i.endDate || '9999';
  g.active.sort((a, b) => endKey(a).localeCompare(endKey(b)) || (a.name || '').localeCompare(b.name || ''));
  return g;
};

// A plan form's fields as the item to save. An unchanged dose keeps its original type (number or text).
export const formToPlan = (f, initial) => {
  const doseIn = String(f.dose ?? '').trim();
  const num = Number(doseIn);
  const dose = initial && doseIn === String(initial.dose ?? '') ? (initial.dose ?? null)
    : doseIn === '' ? null : Number.isFinite(num) ? num : doseIn;
  const t = (v) => String(v ?? '').trim() || null;
  return {
    ...(initial?.itemId ? { itemId: initial.itemId } : {}),
    name: f.name.trim(), kind: f.kind, dose, unit: t(f.unit),
    frequency: t(f.frequency), startDate: f.startDate || null, endDate: f.endDate || null,
    reason: t(f.reason), watchFor: t(f.watchFor), condition: t(f.condition),
  };
};
