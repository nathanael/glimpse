// The first-week guide: a welcome on first open, a Getting started card on Home, and one tip the
// first time each main screen opens. It runs for a week from the welcome, or until hidden.
// Kept on this device only (localStorage), like the Home span and shortcuts.
//
// { start: 'YYYY-MM-DD', welcomed: bool, hidden: bool, off: bool, tips: { [id]: true } }
//   off: someone who already uses the app (data older than today): no guide, ever, unless
//        Settings' "Show the guide again" starts a fresh one.

export const GUIDE_KEY = 'glimpse_guide_v1';
export const GUIDE_DAYS = 7;

export const loadGuide = () => {
  try { return JSON.parse(localStorage.getItem(GUIDE_KEY)) || null; } catch { return null; }
};

export const saveGuide = (state) => {
  try { localStorage.setItem(GUIDE_KEY, JSON.stringify(state)); } catch { /* private mode */ }
  try { window.dispatchEvent(new Event('glimpse-guide')); } catch { /* no window in tests */ }
  return state;
};

const dayKey = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

// Whole days from the guide's first day to `now` (0 on the first day)
export const guideDay = (state, now = new Date()) => {
  if (!state?.start) return 0;
  const a = new Date(`${state.start}T12:00:00`);
  const b = new Date(`${dayKey(now)}T12:00:00`);
  return Math.round((b - a) / 864e5);
};

// The card and tips show for a week after the welcome, unless hidden or switched off
export const guideActive = (state, now = new Date()) =>
  !!state && !state.off && !state.hidden && !!state.welcomed && guideDay(state, now) < GUIDE_DAYS;

// The welcome shows once, before anything else, to someone new
export const needsWelcome = (state) => !!state && !state.off && !state.welcomed && !state.hidden;

// forced: started from Settings ("Show the guide again"), so existing history doesn't switch it off
export const startGuide = (now = new Date(), forced = false) => saveGuide({ start: dayKey(now), welcomed: false, hidden: false, off: false, forced, tips: {} });

// History arriving later (signing in on a new phone) switches a guide off, unless it was asked for
export const shouldSwitchOff = (state, maps) => !!state && !state.off && !state.forced && !!state.start && hasHistory(maps, state.start);

// Anything logged before `before` (a day key; today by default) means this isn't someone new
export const hasHistory = (maps, before = dayKey(new Date())) =>
  maps.some((m) => m && Object.keys(m).some((k) => /^\d{4}-\d{2}-\d{2}/.test(k) && k.slice(0, 10) < before));

// First open on this device: start a guide for someone new, switch it off for anyone with history.
// Returns the state to use.
export const firstLook = ({ signedIn, history, hasLists }, now = new Date()) => {
  const s = loadGuide();
  if (s) return s;
  if (history || signedIn || hasLists) return saveGuide({ off: true });
  return startGuide(now);
};

export const tipSeen = (state, id) => !!state?.tips?.[id];
export const markTip = (id) => {
  const s = loadGuide() || {};
  return saveGuide({ ...s, tips: { ...(s.tips || {}), [id]: true } });
};
