import { describe, it, expect } from 'vitest';
import { splitLongDescriptions } from '../itemNotes';

const long = 'x'.repeat(120);
describe('splitLongDescriptions', () => {
  it('leaves short descriptions and items with notes alone', () => {
    const items = [{ id: 'a', description: 'HCl' }, { id: 'b', description: long, notes: 'kept' }];
    expect(splitLongDescriptions(items)).toBe(items);
  });
  it('moves a long description into notes, preferring the full plan text', () => {
    const [a, b] = splitLongDescriptions(
      [{ id: 'b1-hcl-tolerance-test-1796629630480848924', description: long.slice(0, 80) }, { id: 'other', description: long }],
      (d) => (d.id === 'other' ? null : { reason: long, frequency: 'Mornings' }),
    );
    expect(a).toMatchObject({ description: 'Thiamine HCl, mornings with food', notes: `${long} · Mornings` });
    expect(b).toMatchObject({ description: '', notes: long });
  });
});
