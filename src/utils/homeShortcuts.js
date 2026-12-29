// Home shortcuts: the first five buttons of the Home grid are chosen by the person (More stays
// fixed in the sixth slot). Hold a button on Home, drag to a choice on the sheet, let go to swap.
// Kept per device in localStorage, like the check-in blocks; not synced.

export const SHORTCUT_GROUPS = [
  { name: 'Log', ids: ['checkin', 'pills', 'bp', 'note', 'habits', 'adhoc', 'talk', 'flare'] },
  { name: 'Look back', ids: ['progress', 'sleep', 'bpReadings'] },
  { name: 'Lists & tools', ids: ['manage', 'symptoms', 'calendar', 'copy'] },
];

export const SHORTCUT_IDS = SHORTCUT_GROUPS.flatMap((g) => g.ids);
// Symptoms: Edit symptoms opened straight on AM before noon, PM after (All in Simple mode).
// v7.37.0 had separate Edit AM / Edit PM buttons; a saved one becomes Symptoms.
const RENAMED = { symAm: 'symptoms', symPm: 'symptoms' };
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
    if (Array.isArray(saved) && saved.some((id) => RENAMED[id])) {
      saved = saved.map((id) => RENAMED[id] || id);
      // Both were on Home: the second spot gets the first default button not already there.
      const seen = new Set();
      saved = saved.map((id) => {
        if (!seen.has(id)) { seen.add(id); return id; }
        const spare = [...DEFAULT_SHORTCUTS, ...SHORTCUT_IDS].find((x) => !saved.includes(x) && !seen.has(x));
        seen.add(spare);
        return spare;
      });
      localStorage.setItem(KEY, JSON.stringify(saved));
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

// Button colors. Each of the five slots starts on its usual look (top row violet, bottom row
// dark) and can be set to Dark, Violet or Light from the swap sheet. Kept per device.
export const TONES = [
  { id: 'dark', label: 'Dark' },
  { id: 'violet', label: 'Violet' },
  { id: 'light', label: 'Light' },
];
const TONE_KEY = 'homeShortcutTones_v1';
export const defaultTone = (slot) => (slot < 3 ? 'violet' : 'dark');

export function loadTones() {
  const out = [0, 1, 2, 3, 4].map(defaultTone);
  try {
    const saved = JSON.parse(localStorage.getItem(TONE_KEY));
    if (Array.isArray(saved)) saved.forEach((t, i) => { if (i < 5 && TONES.some((x) => x.id === t)) out[i] = t; });
  } catch { /* private mode or bad JSON */ }
  return out;
}

export function saveTones(tones) {
  try { localStorage.setItem(TONE_KEY, JSON.stringify(tones)); } catch { /* private mode */ }
}

// How Check-in and Pills show today's progress (A-E, tried from the swap sheet), and what the
// Check-in icon turns into once the check-in on screen is done. Kept per device.
export const PROGRESS_STYLES = [
  { id: 'A', label: 'Sweep' },
  { id: 'B', label: 'Edge' },
  { id: 'C', label: 'Dial' },
  { id: 'D', label: 'Fill' },
  { id: 'E', label: 'Corner' },
];
// Done looks: the sun or moon dulled (Dim: faded; Gray: color drained; Faded: the whole button
// steps back), or swapped for a Tick.
export const DONE_LOOKS = [
  { id: 'dim', label: 'Dim' },
  { id: 'gray', label: 'Gray' },
  { id: 'fade', label: 'Faded' },
  { id: 'tick', label: 'Tick' },
];
const LOOK_KEY = 'homeProgressLook_v1';
export function loadLook() {
  const out = { style: 'C', done: 'dim' };
  try {
    const saved = JSON.parse(localStorage.getItem(LOOK_KEY)) || {};
    if (PROGRESS_STYLES.some((x) => x.id === saved.style)) out.style = saved.style;
    if (DONE_LOOKS.some((x) => x.id === saved.done)) out.done = saved.done;
  } catch { /* private mode or bad JSON */ }
  return out;
}
export function saveLook(look) {
  try { localStorage.setItem(LOOK_KEY, JSON.stringify(look)); } catch { /* private mode */ }
}
