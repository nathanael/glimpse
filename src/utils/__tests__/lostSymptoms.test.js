import { describe, it, expect } from 'vitest';
import { lostSymptomsToRestore } from '../lostSymptoms';

describe('lostSymptomsToRestore', () => {
  const entries = {
    '2026-03-01-neck-tension-morning': { severity: 2 },
    '2026-08-01-itching': { severity: 1 },
    '2026-05-01-x': { severity: 1, symptomId: 'depression' },
  };
  it('adds hidden definitions only for lost ids that still have entries', () => {
    const r = lostSymptomsToRestore([{ id: 'itching-123', name: 'Itching', order: 5 }], entries);
    expect(r.map((s) => s.id).sort()).toEqual(['depression', 'itching', 'neck-tension']);
    expect(r.every((s) => s.active === false)).toBe(true);
    expect(r.find((s) => s.id === 'itching').name).toBe('Itching (old)');
    expect(r.find((s) => s.id === 'neck-tension').name).toBe('Neck tension');
  });
  it('leaves ids that already have a definition, even a deleted one', () => {
    const r = lostSymptomsToRestore([{ id: 'neck-tension', name: 'Neck', deletedAt: '2026-12-01' }], entries);
    expect(r.some((s) => s.id === 'neck-tension')).toBe(false);
  });
  it("a newer item's entries don't count for the lost id", () => {
    const r = lostSymptomsToRestore([], { '2026-12-01-floating-stool-1796027370936429406-morning': { severity: 1 } });
    expect(r).toEqual([]);
  });
  it('nothing to add when nothing is lost', () => {
    expect(lostSymptomsToRestore([], {})).toEqual([]);
  });
});
