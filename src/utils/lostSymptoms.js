// Symptoms whose definitions went missing before soft delete existed, while their entries stayed
// (found 2026-12-28 in the Mac copy of the logs). Each comes back hidden, under a name made from its
// id, so its history can be charted and brought back. Entries are never touched.

export const LOST_SYMPTOMS = [
  ['neck-tension', 'Neck tension'],
  ['gut-tension', 'Gut tension'],
  ['restless-legs', 'Restless legs'],
  ['twitching', 'Twitching'],
  ['leg-ache', 'Leg ache'],
  ['achne', 'Acne'],
  ['apathy', 'Apathy'],
  ['clammy-hands', 'Clammy hands'],
  ['depression', 'Depression'],
  ['floating-stool', 'Floating stool'],
  ['fluid-retention', 'Fluid retention'],
  ['heart-flutters', 'Heart flutters'],
  ['high-stress-peaks-on-movement', 'High stress peaks on movement'],
  ['hot-flashes', 'Hot flashes'],
  ['hypo-agency', 'Hypo-agency'],
  ['itching', 'Itching'],
  ['metallic-taste', 'Metallic taste'],
  ['poor-sleep-quality', 'Poor sleep quality'],
  ['sympathetic-voice', 'Sympathetic voice'],
];

// Exact owner only: a key is `${date}-${id}` or `${date}-${id}-${period}`, so 'itching' must not
// match a newer 'itching-1790…' item's entries
const hasEntries = (entries, id) => Object.entries(entries || {}).some(([key, e]) => {
  if (e?.symptomId != null) return e.symptomId === id;
  const rest = key.slice(11);
  return rest === id || (rest.startsWith(`${id}-`) && !/^\d/.test(rest.slice(id.length + 1)));
});

/**
 * The lost symptoms to add back: only ids with no definition (live, hidden or deleted) that still
 * have entries. A name already on the list gets " (old)" so the two can be told apart.
 */
export function lostSymptomsToRestore(symptoms, entries, now = new Date()) {
  const list = symptoms || [];
  const ids = new Set(list.map((s) => s.id));
  const names = new Set(list.map((s) => (s.name || '').trim().toLowerCase()));
  const order = Math.max(0, ...list.map((s) => s.order || 0));
  return LOST_SYMPTOMS
    .filter(([id]) => !ids.has(id) && hasEntries(entries, id))
    .map(([id, base], i) => {
      const name = names.has(base.toLowerCase()) ? `${base} (old)` : base;
      return {
        id, name, active: false, order: order + 1 + i,
        history: [{ type: 'created', timestamp: now.toISOString(), snapshot: { name, active: false, description: '' }, restored: true }],
      };
    });
}
