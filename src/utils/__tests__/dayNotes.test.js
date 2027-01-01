import { describe, it, expect } from 'vitest';
import { noteRows, firstLine, dayLabel } from '../dayNotes';

const now = new Date(2027, 0, 1, 9);

describe('day notes list', () => {
  const notes = {
    '2027-01-01': { text: 'Good energy after walk.' },
    '2026-12-31': { text: 'Flare check: in a flare (unusual for me: brain fog).\n\nSlept late, heavy dinner.' },
    '2026-12-20': { text: 'Family visit' },
    '2025-11-02': { text: 'Old one' },
    '2026-12-19': { text: '   ' },
    'prefs': { text: 'not a day' },
  };

  it('groups newest first: this week, then months (year when not this year)', () => {
    const g = noteRows(notes, '', now);
    expect(g.map((x) => x.name)).toEqual(['This week', 'December 2026', 'November 2025']);
    expect(g[0].rows.map((r) => r.key)).toEqual(['2027-01-01', '2026-12-31']);
  });

  it('tags in-a-flare days and skips the flare line in the preview', () => {
    const y = noteRows(notes, '', now)[0].rows[1];
    expect(y.flare).toBe(true);
    expect(y.line).toBe('Slept late, heavy dinner.');
    expect(y.label).toBe('Yesterday');
  });

  it('searches text and day names', () => {
    expect(noteRows(notes, 'family', now).flatMap((g) => g.rows).map((r) => r.key)).toEqual(['2026-12-20']);
    expect(noteRows(notes, 'today', now).flatMap((g) => g.rows).map((r) => r.key)).toEqual(['2027-01-01']);
  });

  it('labels and first lines', () => {
    expect(dayLabel('2027-01-01', now)).toBe('Today');
    expect(firstLine('\n\nFlare check: not a flare.')).toBe('Flare check: not a flare.');
  });
});
