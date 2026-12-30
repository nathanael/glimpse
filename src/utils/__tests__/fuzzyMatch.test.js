import { describe, it, expect } from 'vitest';
import { nameScore, findSimilar, editDistance, related } from '../fuzzyMatch';
import { lastLoggedDate } from '../softDelete';

describe('fuzzyMatch', () => {
  it('scores exact, prefix, typo and word matches', () => {
    expect(nameScore('magnesium glycinate', 'Magnesium Glycinate')).toBe(1);
    expect(nameScore('Magnes', 'Magnesium glycinate')).toBeGreaterThan(0.8);
    expect(nameScore('magnesim', 'Magnesium glycinate')).toBeGreaterThan(0.45);
    expect(nameScore('glycinate mag', 'Magnesium glycinate')).toBeGreaterThan(0.45);
    expect(nameScore('brain fogg', 'Brain fog')).toBeGreaterThan(0.45);
    expect(nameScore('vitamin d3', 'Vitamin D-3')).toBe(1);
    expect(nameScore('fish', 'Ashwagandha')).toBe(0);
    expect(nameScore('zinc', 'Iron')).toBe(0);
    expect(nameScore('a', 'Alcohol')).toBe(0);
  });
  it('counts swapped letters as one edit', () => {
    expect(editDistance('alcohol', 'alchool')).toBe(1);
  });
  it('finds hidden and deleted items across lists, best first', () => {
    const res = findSimilar('alchol', [
      ['supplement', [{ id: 'a', name: 'Ashwagandha', active: true }]],
      ['factor', [{ id: 'b', name: 'Alcohol', active: false }, { id: 'c', name: 'Alcohol (wine)', deletedAt: '2026-11-01', active: false }]],
    ]);
    expect(res.map((r) => r.item.id)).toEqual(['b', 'c']);
    expect(res[0].status).toBe('hidden');
    expect(res[1].status).toBe('deleted');
  });
  it('finds an item by a name it had before', () => {
    const fibro = { id: 'f', name: 'Fibromyalgia', active: true, history: [{ type: 'updated', changes: { name: { from: 'Cramped, knotted muscles', to: 'Fibromyalgia' } } }] };
    const [m] = findSimilar('knotted muscles', [['symptom', [fibro]]]);
    expect(m.item.id).toBe('f');
    expect(m.was).toBe('Cramped, knotted muscles');
  });
  it('finds a hidden item by a related word', () => {
    const items = [{ id: 'ft', name: 'Fascial tightness', active: false }, { id: 'b', name: 'Bloating', active: true }];
    const res = findSimilar('Muscle tension', [['symptom', items]]);
    expect(res.map((r) => r.item.id)).toEqual(['ft']);
    expect(res[0].related).toBe(true);
    expect(related('tired', 'Daytime fatigue')).toBe(true);
    expect(related('tired', 'Bloating')).toBe(false);
  });
  it('last logged date only counts the exact item', () => {
    const e = {
      '2026-12-04-fascial-tightness-morning': { severity: 2 },
      '2026-12-10-fascial-tightness-evening': { severity: -1 },
      '2026-12-20-fascial-tightness-2-morning': { severity: 3 },
    };
    expect(lastLoggedDate(e, 'fascial-tightness', 'symptomId')).toBe('2026-12-04');
  });
});
