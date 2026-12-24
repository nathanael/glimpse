// Home shortcuts: the first five buttons of the Home grid are chosen by the person (More stays
// fixed in the sixth slot). Hold a button on Home, drag to a choice on the sheet, let go to swap.
// Kept per device in localStorage, like the check-in blocks; not synced.

export const SHORTCUT_GROUPS = [
  { name: 'Log', ids: ['checkin', 'pills', 'bp', 'note', 'habits', 'adhoc', 'talk', 'flare'] },
  { name: 'Look back', ids: ['progress', 'sleep', 'bpReadings'] },
  { name: 'Lists & tools', ids: ['manage', 'calendar', 'copy'] },
];

export const SHORTCUT_IDS = SHORTCUT_GROUPS.flatMap((g) => g.ids);
export const DEFAULT_SHORTCUTS = ['checkin', 'pills', 'flare', 'note', 'manage'];
const FLARE_MOVED = 'homeShortcuts_flare3'; // set once Flare has been put in the third slot
const KEY = 'homeShortcuts_v1';

export function loadShortcuts() {
  try {
    let saved = JSON.parse(localStorage.getItem(KEY));
    // Once per device: Flare becomes the third button (v7.18.0). The button it replaces stays a
    // choice on the swap sheet. Swapped out again later, it stays out.
    if (Array.isArray(saved) && !localStorage.getItem(FLARE_MOVED)) {
      localStorage.setItem(FLARE_MOVED, '1');
      if (!saved.includes('flare') && saved.length === 5) {
        saved = [...saved];
        saved[2] = 'flare';
        localStorage.setItem(KEY, JSON.stringify(saved));
      }
    }
    if (Array.isArray(saved) && saved.length === 5 && new Set(saved).size === 5 && saved.every((id) => SHORTCUT_IDS.includes(id))) return saved;
  } catch { /* private mode or bad JSON */ }
  return DEFAULT_SHORTCUTS;
}

export function saveShortcuts(slots) {
  try { localStorage.setItem(KEY, JSON.stringify(slots)); } catch { /* private mode */ }
}

// Put `id` in slot `i`. One already on Home trades places with the slot's current button.
export function swapShortcut(slots, i, id) {
  const next = [...slots];
  const j = next.indexOf(id);
  if (j === i) return slots;
  if (j >= 0) next[j] = next[i];
  next[i] = id;
  return next;
}
