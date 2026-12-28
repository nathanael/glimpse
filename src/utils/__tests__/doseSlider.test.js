import { describe, it, expect } from 'vitest';
import { niceStep, doseRange, doseAt, snapPoints, usualDoses, adHocChoices, fmtDose } from '../doseSlider';

describe('doseSlider', () => {
  it('moves in even steps of about 10% that land on the usual dose', () => {
    expect(niceStep(2000, 'IU')).toBe(200);
    expect(niceStep(400, 'mg')).toBe(50);
    expect(niceStep(15, 'mg')).toBe(2.5);
    expect(niceStep(1, 'mg')).toBe(0.1);
    expect(niceStep(0.25, 'mg')).toBe(0.025);
    // No round step lands on 78, so it's the nearest round one and 78 sits between two stops
    expect(niceStep(78, 'mg')).toBe(10);
  });
  it('counts pills in halves or whole ones, whatever the unit is spelled', () => {
    expect(niceStep(6, 'caps')).toBe(1);
    expect(niceStep(3, 'cap')).toBe(1);
    expect(niceStep(0.5, 'cap')).toBe(0.5);
    expect(niceStep(1, 'tab')).toBe(0.5);
    expect(doseRange(0.5, 'cap')).toEqual({ step: 0.5, min: 0.5, max: 1 });
    expect(fmtDose(0.5, 'cap')).toBe('½');
    expect(fmtDose(1.5, 'tab')).toBe('1½');
  });
  it('ranges from one step to double', () => {
    expect(doseRange(200)).toEqual({ step: 20, min: 20, max: 400 });
  });
  it('lands on the nearest stop, the usual dose included, and flags the end zones', () => {
    expect(doseAt(200, 207)).toEqual({ dose: 200, over: null, snap: true });
    expect(doseAt(200, 254)).toEqual({ dose: 260, over: null, snap: false });
    expect(doseAt(200, 420)).toEqual({ dose: 400, over: null, snap: false });
    expect(doseAt(200, 470)).toEqual({ dose: 400, over: 'hi', snap: false });
    expect(doseAt(200, -45)).toEqual({ dose: 20, over: 'lo', snap: false });
    expect(doseAt(78, 81, 'mg').dose).toBe(80);
    expect(doseAt(78, 77, 'mg').dose).toBe(78);
    expect(doseAt(78, 72, 'mg').dose).toBe(70);
  });
  it('marks a couple of round doses', () => {
    expect(snapPoints(500, 'mg')).toEqual([250, 750]);
    expect(snapPoints(2000, 'IU')).toEqual([1000, 3000]);
    expect(doseAt(500, 255, 'mg')).toEqual({ dose: 250, over: null, snap: true });
  });
  it('uses the median logged dose', () => {
    const items = [{ id: 'a', unit: 'mg', defaultDose: 0 }, { id: 'b', unit: 'IU' }];
    const entries = { x: { itemId: 'a', dose: 3, taken: true }, y: { itemId: 'a', dose: 5, taken: true }, z: { itemId: 'a', dose: 3, taken: true } };
    const u = usualDoses(items, entries);
    expect(u.a).toEqual({ usual: 3, count: 3, last: null, lastAt: null });
    expect(u.b.usual).toBe(1000);
  });
  it('offers the most recently taken first and matches typos', () => {
    const items = [{ id: 'm', name: 'Melatonin' }, { id: 'n', name: 'NAC' }, { id: 'z', name: 'Zinc' }, { id: 'a', name: 'Apigenin' }];
    const usual = { m: { count: 9, last: '2026-11-01' }, n: { count: 2, last: '2026-11-20' }, z: { count: 5, last: '2026-11-25' }, a: { count: 0, last: null } };
    expect(adHocChoices(items, { usual, excludeIds: new Set(['z']) }).map((i) => i.id)).toEqual(['n', 'm', 'a']);
    expect(adHocChoices(items, { usual, excludeIds: new Set(), query: 'melatn' }).map((i) => i.id)).toEqual(['m']);
    expect(adHocChoices(items, { usual, excludeIds: new Set(), query: 'z' }).map((i) => i.id)).toEqual(['z']);
    const same = usualDoses([{ id: "p" }, { id: "q" }], { 1: { date: "2026-11-28", itemId: "p", dose: 1, taken: true, at: 1000 }, 2: { date: "2026-11-28", itemId: "q", dose: 1, taken: true, at: 2000 }, 3: { date: "2026-11-20", itemId: "p", dose: 1, taken: true } });
    expect(adHocChoices([{ id: "p", name: "P" }, { id: "q", name: "Q" }], { usual: same, excludeIds: new Set() }).map((i) => i.id)).toEqual(["q", "p"]);
    expect(same.p.last).toBe("2026-11-28");
  });
  it('moves teaspoons in measuring-spoon steps and clicks into round spoons', () => {
    expect(doseRange(1, 'tsp')).toEqual({ step: 0.25, min: 0.25, max: 2 });
    expect(snapPoints(1, 'tsp')).toEqual([0.5, 1.5]);
    expect(snapPoints(0.5, 'tsp')).toEqual([0.25, 0.75]);
    expect(snapPoints(2, 'tsp')).toEqual([1, 3]);
    // A quarter beside a round spoon stays reachable
    expect(doseAt(1, 0.76, 'tsp')).toEqual({ dose: 0.75, over: null, snap: false });
    expect(doseAt(1, 0.95, 'tsp')).toEqual({ dose: 1, over: null, snap: true });
    expect(fmtDose(0.25, 'tsp')).toBe('¼');
    expect(fmtDose(1.5, 'tsp')).toBe('1½');
    expect(fmtDose(0.375, 'tsp')).toBe('⅜');
    expect(fmtDose(2, 'tsp')).toBe('2');
  });
  it('formats', () => { expect(fmtDose(5000)).toBe('5,000'); expect(fmtDose(0.25)).toBe('0.25'); });
});
