// The list of every day's note (phone Notes page): newest first, grouped "This week" then by month,
// each with a short first line and whether that day's flare answer said "in a flare".
import { getDateKey, noteText } from './helpers';
import { flareAnswers } from './flareCheck';

const MARK = 'Flare check:';
const keyDate = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d, 12); };

// "Today", "Yesterday", "Tue 29 Dec"
export const dayLabel = (key, now = new Date()) => {
  if (key === getDateKey(now)) return 'Today';
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (key === getDateKey(y)) return 'Yesterday';
  return keyDate(key).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
};

// The first line worth showing: skips blank lines and the flare answer (the Flare tag says that)
export const firstLine = (text) => {
  const lines = (text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.find((l) => !l.startsWith(MARK)) || lines[0] || '';
};

export const noteRows = (dailyNotes, query = '', now = new Date()) => {
  const flare = flareAnswers(dailyNotes);
  const q = query.trim().toLowerCase();
  const weekAgo = new Date(now); weekAgo.setDate(weekAgo.getDate() - 6);
  const weekKey = getDateKey(weekAgo);
  const thisYear = now.getFullYear();
  const groups = [];
  Object.keys(dailyNotes || {})
    .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && noteText(dailyNotes[k]).trim())
    .sort().reverse()
    .forEach((key) => {
      const text = noteText(dailyNotes[key]);
      const label = dayLabel(key, now);
      if (q && !text.toLowerCase().includes(q) && !label.toLowerCase().includes(q)) return;
      const d = keyDate(key);
      const name = key >= weekKey ? 'This week'
        : d.toLocaleDateString(undefined, d.getFullYear() === thisYear ? { month: 'long' } : { month: 'long', year: 'numeric' });
      let g = groups[groups.length - 1];
      if (!g || g.name !== name) { g = { name, rows: [] }; groups.push(g); }
      g.rows.push({ key, label, line: firstLine(text), flare: flare[key] === true });
    });
  return groups;
};
