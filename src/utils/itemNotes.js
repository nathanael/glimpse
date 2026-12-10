// Description = a short subtext under the name (e.g. "HCl"), shown in lists.
// Notes = the long why/how (often AI-written), shown only on the Edit page and read by the MCP.

export const DESCRIPTION_MAX = 60;

// One-time split (v6.86.0): short subtexts chosen for Nate's items whose description had grown long.
const SHORT = {
  'l-tyrosine-as-needed-1796377270227124245': 'Low-mood days only',
  'l-glutamine-1796377181801445934': '1 g in water, away from meals',
  'biomedica-cognicare-1796123810054869362': 'Focus and memory',
  'biomedica-cognicare-1795940872791583753': 'Focus and memory',
  'liver-support-vital-nutrients-1796123153244188004': 'Phase 1-2 liver support',
  'b1-hcl-tolerance-test-1796629630480848924': 'Thiamine HCl, mornings with food',
  'bovine-colostrum-1796388436268612216': 'Biokygen, 30% IgG',
  'biogaia-protectis-1795346829395899746': 'Methane support',
  'binder-activated-charcoal-or-takesumi-1796123153244875634': 'Only during a malaise wave',
  'invivo-bio-me-mind-mood-1796543023633247400': 'Every other day, Day B',
  'invivo-bio-me-mind-mood-1796519640668863579': 'Every other day, Day B',
  'dietary-vitamin-a-1795346936545930661': 'Supports secretory IgA',
};

// Full text for notes: what the linked plan item says (never cut at 300), else the old description.
const planText = (plan) => (plan ? [plan.reason, plan.frequency].filter(Boolean).join(' · ') : '');

// Items whose description is long and that have no notes yet get { description: short, notes: full }.
// Returns the same array when nothing changes.
export const splitLongDescriptions = (items, planFor = () => null) => {
  let changed = false;
  const next = (items || []).map((item) => {
    const d = (item.description || '').trim();
    if (item.notes || d.length <= DESCRIPTION_MAX) return item;
    changed = true;
    const full = planText(planFor(item));
    return { ...item, description: SHORT[item.id] || '', notes: full.length >= d.length ? full : d };
  });
  return changed ? next : items;
};

// What a list shows under the name: the description, cut to one short line (long text belongs in notes).
export const subtext = (d) => {
  const s = (d || '').trim();
  return s.length > DESCRIPTION_MAX ? `${s.slice(0, DESCRIPTION_MAX - 1).trimEnd()}…` : s;
};
