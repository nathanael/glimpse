import { describe, it, expect } from 'vitest';
import { planProgress, phoneGroups, formToPlan } from '../plan';

const T = '2026-12-28';
describe('phone plan rows', () => {
  it('labels progress by phase', () => {
    expect(planProgress({ startDate: '2026-11-24', endDate: '2027-01-05' }, T)).toMatchObject({ phase: 'active', label: '8 days left' });
    expect(planProgress({ startDate: '2026-11-21', endDate: '2027-03-20' }, T).label).toBe('12 wks left');
    expect(planProgress({ startDate: '2026-12-01', endDate: T }, T).label).toBe('Last day');
    expect(planProgress({ startDate: '2026-12-01', endDate: '2026-12-29' }, T).label).toBe('1 day left');
    expect(planProgress({ startDate: '2026-12-04' }, T)).toMatchObject({ label: 'Ongoing', frac: null });
    expect(planProgress({ startDate: '2026-12-29' }, T).label).toBe('Starts tomorrow');
    expect(planProgress({ startDate: '2026-12-30' }, T).label).toBe('Starts Wed');
    expect(planProgress({ startDate: '2027-01-05' }, T).label).toBe('Starts Jan 5');
    expect(planProgress({ status: 'planned' }, T).label).toBe('No start date');
    expect(planProgress({ startDate: '2026-12-01', endedOn: '2026-12-04', status: 'ended' }, T).label).toBe('Ended Dec 4');
  });
  it('keeps the bar between 0 and 1', () => {
    const f = planProgress({ startDate: '2026-12-01', endDate: '2026-12-10' }, '2026-12-05').frac;
    expect(f).toBeCloseTo(0.5);
    expect(planProgress({ endDate: '2027-01-01' }, T).frac).toBe(null);
  });
  it('orders Now by soonest end, open-ended last', () => {
    const g = phoneGroups([
      { itemId: 'a', name: 'A', startDate: '2026-12-01' },
      { itemId: 'b', name: 'B', startDate: '2026-12-01', endDate: '2027-03-01' },
      { itemId: 'c', name: 'C', startDate: '2026-12-01', endDate: '2027-01-01' },
    ], T);
    expect(g.active.map((i) => i.itemId)).toEqual(['c', 'b', 'a']);
  });
  it('turns form fields into the saved item', () => {
    expect(formToPlan({ name: ' Zinc ', kind: 'supplement', dose: '7.5', unit: 'mg', frequency: '', startDate: '', endDate: '', reason: null, watchFor: ' x ', condition: '' }))
      .toEqual({ name: 'Zinc', kind: 'supplement', dose: 7.5, unit: 'mg', frequency: null, startDate: null, endDate: null, reason: null, watchFor: 'x', condition: null });
    const initial = { itemId: 'i', dose: '1/2' };
    expect(formToPlan({ name: 'A', kind: 'food', dose: '1/2', unit: null }, initial)).toMatchObject({ itemId: 'i', dose: '1/2', unit: null });
  });
});
