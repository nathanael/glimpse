import { describe, it, expect } from 'vitest';
import { stepsOf, doseOn, nextStep, setDoseNow, stepRows, fromRows, newStep, doseFix, doseFixes, doseNews, nextStepText, rangeText } from '../doseSteps';
import { moveStart, dragDates, applyEdits, editsFor } from '../plan';

const plan = {
  itemId: 'p', name: 'Mg', kind: 'supplement', dose: 100, unit: 'mg', startDate: '2026-12-24', endDate: '2027-03-18',
  doseSteps: [{ date: '2027-01-21', dose: 200 }, { date: '2027-01-07', dose: 150 }, { date: 'bad', dose: 'x' }],
  linked: { kind: 'supplement', id: 'mg' },
};

describe('dose steps', () => {
  it('sorts steps and drops bad ones', () => {
    expect(stepsOf(plan)).toEqual([{ date: '2027-01-07', dose: 150 }, { date: '2027-01-21', dose: 200 }]);
    expect(stepsOf({})).toEqual([]);
  });
  it('gives the dose on a day and the next change', () => {
    expect(doseOn(plan, '2026-12-30')).toEqual({ date: null, dose: 100, prev: null });
    expect(doseOn(plan, '2027-01-07')).toEqual({ date: '2027-01-07', dose: 150, prev: 100 });
    expect(doseOn(plan, '2027-02-01').dose).toBe(200);
    expect(nextStep(plan, '2026-12-30')).toMatchObject({ date: '2027-01-07', dose: 150, up: true });
    expect(nextStep(plan, '2027-02-01')).toBeNull();
    expect(nextStepText(plan, '2027-01-08')).toBe('↑ 200 mg Jan 21');
    expect(nextStepText({ ...plan, doseSteps: [{ date: '2027-01-07', dose: 50 }] }, '2027-01-01')).toBe('↓ 50 mg Jan 7');
    expect(rangeText(plan)).toBe('100 → 200 mg');
  });
  it('a dose changed by hand changes the one in force', () => {
    expect(setDoseNow(plan, 120, '2026-12-30')).toEqual({ dose: 120 });
    expect(setDoseNow(plan, 175, '2027-01-10')).toEqual({ doseSteps: [{ date: '2027-01-07', dose: 175 }, { date: '2027-01-21', dose: 200 }] });
  });
  it('round-trips editor rows, dropping incomplete or too-early changes', () => {
    const rows = stepRows(plan);
    expect(rows[0]).toEqual({ date: null, dose: '100' });
    rows.push({ date: '2027-02-04', dose: '' }, { date: '2026-12-20', dose: '50' });
    expect(fromRows(rows, plan.startDate)).toEqual({ dose: 100, doseSteps: [{ date: '2027-01-07', dose: 150 }, { date: '2027-01-21', dose: 200 }] });
    expect(newStep(stepRows(plan), '2026-12-30')).toEqual({ date: '2027-02-04', dose: '200' });
    expect(newStep(stepRows({ dose: 5 }), '2026-12-30')).toEqual({ date: '2027-01-06', dose: '5' });
  });
  it('sets the supplement dose once per step', () => {
    const def = { id: 'mg', defaultDose: 100, unit: 'mg' };
    expect(doseFix(def, plan, '2027-01-06')).toBeNull();
    const fix = doseFix(def, plan, '2027-01-07');
    expect(fix).toEqual({ defaultDose: 150, unit: 'mg', doseStep: '2027-01-07', doseWas: 100 });
    // Changed by hand after the step: left alone until the next one
    expect(doseFix({ ...def, ...fix, defaultDose: 140 }, plan, '2027-01-10')).toBeNull();
    expect(doseFix({ ...def, ...fix }, plan, '2027-01-21')).toMatchObject({ defaultDose: 200, doseWas: 150 });
    expect(doseFix(def, { ...plan, status: 'ended' }, '2027-01-07')).toBeNull();
    expect(doseFix(def, { ...plan, linked: { kind: 'supplement', id: 'other' } }, '2027-01-07')).toBeNull();
    expect(doseFixes([def], [plan], '2027-01-07')).toEqual([{ id: 'mg', fix }]);
  });
  it('flags a new dose for three days', () => {
    const def = { defaultDose: 150, doseStep: '2027-01-07', doseWas: 100 };
    expect(doseNews(def, '2027-01-06')).toBeNull();
    expect(doseNews(def, '2027-01-09')).toEqual({ was: 100, up: true });
    expect(doseNews(def, '2027-01-10')).toBeNull();
    expect(doseNews({ ...def, defaultDose: 100 }, '2027-01-07')).toBeNull();
  });
  it('moves with the plan dates and survives as an edit on Claude items', () => {
    const moved = stepsOf({ doseSteps: moveStart(plan, '2026-12-31').doseSteps });
    expect(moved).toEqual([{ date: '2027-01-14', dose: 150 }, { date: '2027-01-28', dose: 200 }]);
    expect(stepsOf(dragDates(plan, 'move', 7, '2026-12-30'))[0].date).toBe('2027-01-14');
    const raw = { ...plan, author: 'claude', doseSteps: [{ date: '2027-01-07', dose: 150 }] };
    expect(editsFor(raw, { doseSteps: [{ date: '2027-01-07', dose: 150 }] })).toEqual({});
    const edits = editsFor(raw, { doseSteps: [{ date: '2027-01-08', dose: 150 }] });
    expect(applyEdits({ ...raw, edits }).doseSteps[0].date).toBe('2027-01-08');
  });
});

describe('carrying doses across a step', () => {
  it('turns the old dose into the new one only on the step day', async () => {
    const { carriedDose, defDoseNow } = await import('../doseSteps');
    const def = { defaultDose: 150, doseStep: '2027-01-07', doseWas: 100 };
    expect(carriedDose(def, 100, '2027-01-06', '2027-01-07')).toBe(150);
    expect(carriedDose(def, 80, '2027-01-06', '2027-01-07')).toBe(80);
    expect(carriedDose(def, 100, '2027-01-07', '2027-01-08')).toBe(100);
    expect(defDoseNow({ dose: 100, doseSteps: [{ date: '2027-01-07', dose: 150 }] }, '2027-01-08')).toEqual({ defaultDose: 150, doseStep: '2027-01-07', doseWas: 100 });
    expect(defDoseNow({ dose: 100, doseSteps: [] }, '2027-01-08')).toEqual({ defaultDose: 100, doseStep: null, doseWas: null });
  });
});
