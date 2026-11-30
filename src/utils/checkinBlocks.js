// What the check-in (Rapid entry) asks, per time period: four blocks the person turns on or off.
// Stored on this device. Morning leaves Supplements off by default (the day's pills aren't taken
// yet); Evening and the single daily check-in ask everything.

export const BLOCKS = [
  { id: 'symptoms', label: 'Symptoms', color: '#fb7185' },
  { id: 'wellbeing', label: 'Wellbeing', color: '#4ade80' },
  { id: 'habits', label: 'Habits', color: '#3b82f6' },
  { id: 'supplements', label: 'Supplements', color: '#8b5cf6' },
];

export const CHECKIN_BLOCKS_KEY = 'symptomTracker_checkinBlocks';

const ALL_ON = { symptoms: true, wellbeing: true, habits: true, supplements: true };
const DEFAULTS = { morning: { ...ALL_ON, supplements: false }, evening: ALL_ON, daily: ALL_ON };

export const blocksFor = (saved, periodId) => ({ ...(DEFAULTS[periodId] || ALL_ON), ...(saved?.[periodId] || {}) });

export const toggleBlock = (saved, periodId, id) => {
  const cur = blocksFor(saved, periodId);
  return { ...(saved || {}), [periodId]: { ...cur, [id]: !cur[id] } };
};

// Supplements on in any period: the check-in may ask about the pills
export const asksSupplements = (saved, periods) => periods.some((p) => blocksFor(saved, p.id).supplements);
