import { describe, it, expect } from 'vitest';
import { lastDays, rankSupplements, rankSymptoms, matches } from './seriesRank';

const dates = lastDays('2026-12-28', 5); // Dec 24..28

describe('lastDays', () => {
  it('ends on today, oldest first, across a month edge', () => {
    expect(dates).toEqual(['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28']);
    expect(lastDays('2026-03-01', 2)).toEqual(['2026-02-28', '2026-03-01']);
  });
});

describe('rankSupplements', () => {
  const items = [
    { id: 'a', name: 'Alpha', defaultDose: 100 },
    { id: 'b', name: 'Beta', defaultDose: 5 },
    { id: 'c', name: 'Gamma', active: false },
    { id: 'd', name: 'Delta' },
  ];
  const se = {
    '2026-12-27-a': { taken: true, dose: 200 },
    '2026-12-24-b': { taken: true }, '2026-12-25-b': { taken: true }, '2026-12-26-b': { taken: false },
    '2026-12-28-c': { taken: true, dose: 1 },
  };
  const r = rankSupplements(items, se, dates);
  it('puts listed items first, most days taken on top, hidden ones folded', () => {
    expect(r.top.map((x) => x.item.id)).toEqual(['b', 'a', 'd']);
    expect(r.rest.map((x) => x.item.id)).toEqual(['c']);
  });
  it('keeps each day dose, falling back to the usual dose', () => {
    expect(r.top[0].values).toEqual([5, 5, null, null, null]);
    expect(r.top[1].values).toEqual([null, null, null, 200, null]);
  });
});

describe('rankSymptoms', () => {
  const syms = [
    { id: 'x', name: 'Xeno' }, { id: 'y', name: 'Yarrow' }, { id: 'z', name: 'Zed' },
    { id: 'w', name: 'Energy', kind: 'wellbeing' },
  ];
  const e = {
    '2026-12-28-x-morning': { severity: 3 }, '2026-12-28-x-evening': { severity: 1 },
    '2026-12-27-x-morning': { severity: 2 }, '2026-12-26-x-morning': { severity: 2 },
    '2026-12-25-z-morning': { severity: 5 },
    '2026-12-27-y-morning': { severity: 0 }, '2026-12-26-y-morning': { severity: -1 },
    '2026-12-27-w-morning': { severity: 4 },
  };
  it('sorts symptoms by 30-day average and folds the quiet and never-rated ones', () => {
    const r = rankSymptoms(syms, e, dates, 'ampm');
    expect(r.top.map((x) => x.item.id)).toEqual(['x']);
    expect(r.rest.map((x) => x.item.id)).toEqual(['z', 'y']); // z: one 5 is not enough days
    expect(r.top[0].values[4]).toBe(2);
    expect(r.rest[1].values[2]).toBe(null); // N/A is not a 0
  });
  it('wellbeing tab holds only wellbeing, nothing folded', () => {
    const r = rankSymptoms(syms, e, dates, 'ampm', true);
    expect(r.top.map((x) => x.item.id)).toEqual(['w']);
    expect(r.rest).toEqual([]);
  });
  it('hidden symptoms fold into their own Hidden group, history intact', () => {
    const withHidden = [...syms, { id: 'f', name: 'Fascial tightness', active: false }];
    const he = { ...e, '2026-12-27-f-morning': { severity: 4 } };
    const r = rankSymptoms(withHidden, he, dates, 'ampm');
    expect(r.hidden.map((x) => x.item.id)).toEqual(['f']);
    expect([...r.top, ...r.rest].some((x) => x.item.id === 'f')).toBe(false);
    expect(r.hidden[0].values[dates.indexOf('2026-12-27')]).toBe(4);
  });
});

describe('matches', () => {
  it('finds by name or subtext, any case', () => {
    expect(matches({ name: 'Glycine', description: '' }, 'gly')).toBe(true);
    expect(matches({ name: 'Anxiety', description: 'Physical' }, 'PHYS')).toBe(true);
    expect(matches({ name: 'Zinc' }, 'mag')).toBe(false);
  });
});
