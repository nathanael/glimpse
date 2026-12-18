import { describe, it, expect } from 'vitest';
import { pillsFor, askGroups, needsAsk, nothingCheckedOn } from '../checkinPills';
import { getDateKey } from '../helpers';

// Every way a supplement can be on (or off) the day's Pills list must land in the same place in the
// check-in's Supplements step: 'Not taken yet' (untaken) or 'Marked as taken · review' (taken).
const day = (k) => new Date(`${k}T12:00:00`);
const TODAY = '2026-12-18';
const sup = (id, extra = {}) => ({ id, name: id, unit: 'mg', defaultDose: 1, active: true, schedule: { type: 'daily', startDate: '2026-12-01' }, ...extra });
const byHand = (id, k = TODAY) => ({ [`${k}-${id}`]: { date: k, itemId: id, dose: 1, taken: true, at: 1 } });
const copied = (id, k = TODAY) => ({ [`${k}-${id}`]: { date: k, itemId: id, dose: 1, taken: true } });
const ids = (list) => list.map((i) => i.id).sort();
const pillsIds = (items, entries, k = TODAY) => { const { due, extra } = pillsFor(items, entries, day(k)); return ids([...due, ...extra]); };
const stepIds = (items, entries, k = TODAY) => { const { untaken, taken } = askGroups(items, entries, day(k)); return ids([...untaken, ...taken]); };

describe('check-in Supplements step vs Pills', () => {
  it('daily, unchecked: Not taken yet', () => {
    const items = [sup('a')];
    expect(ids(askGroups(items, {}, day(TODAY)).untaken)).toEqual(['a']);
    expect(needsAsk(items, {}, day(TODAY))).toBe(true);
  });

  it('checked by hand this morning (Invivo case): Marked as taken, never dropped', () => {
    const items = [sup('invivo', { schedule: { type: 'interval', interval: 2, startDate: TODAY } }), sup('b')];
    const entries = byHand('invivo');
    const g = askGroups(items, entries, day(TODAY));
    expect(ids(g.taken)).toEqual(['invivo']);
    expect(ids(g.untaken)).toEqual(['b']);
    expect(stepIds(items, entries)).toEqual(pillsIds(items, entries));
  });

  it('copied from yesterday at app start (no tap time): Marked as taken, and asks to review', () => {
    const items = [sup('a')];
    const entries = copied('a');
    expect(ids(askGroups(items, entries, day(TODAY)).taken)).toEqual(['a']);
    expect(needsAsk(items, entries, day(TODAY), { review: true })).toBe(true);
    expect(needsAsk(items, entries, day(TODAY))).toBe(false);
  });

  it('copied and already looked over: still listed, no longer forces the step open', () => {
    const items = [sup('a')];
    const entries = { [`${TODAY}-a`]: { ...copied('a')[`${TODAY}-a`], checked: 5 } };
    expect(ids(askGroups(items, entries, day(TODAY)).taken)).toEqual(['a']);
    expect(needsAsk(items, entries, day(TODAY), { review: true })).toBe(false);
  });

  it('everything checked by hand: step not needed, but if opened it shows them all', () => {
    const items = [sup('a'), sup('b')];
    const entries = { ...byHand('a'), ...byHand('b') };
    expect(needsAsk(items, entries, day(TODAY), { review: true })).toBe(false);
    expect(ids(askGroups(items, entries, day(TODAY)).taken)).toEqual(['a', 'b']);
  });

  it('every 2 days: on its day it is asked, on the off day it is on neither screen', () => {
    const items = [sup('alt', { schedule: { type: 'interval', interval: 2, startDate: '2026-12-16' } })];
    expect(stepIds(items, {}, '2026-12-18')).toEqual(['alt']);
    expect(pillsIds(items, {}, '2026-12-17')).toEqual([]);
    expect(stepIds(items, {}, '2026-12-17')).toEqual([]);
  });

  it('every 2 days, taken on the off day anyway: shows as taken on both screens', () => {
    const items = [sup('alt', { schedule: { type: 'interval', interval: 2, startDate: '2026-12-16' } })];
    const entries = byHand('alt', '2026-12-17');
    expect(pillsIds(items, entries, '2026-12-17')).toEqual(['alt']);
    expect(ids(askGroups(items, entries, day('2026-12-17')).taken)).toEqual(['alt']);
  });

  it('chosen weekdays: only on those days', () => {
    const fri = day('2026-12-18').getDay();
    const items = [sup('wk', { schedule: { type: 'days', days: [fri], startDate: '2026-12-01' } })];
    expect(stepIds(items, {}, '2026-12-18')).toEqual(['wk']);
    expect(stepIds(items, {}, '2026-12-19')).toEqual([]);
  });

  it('start date in the future: off both screens until that day, then asked', () => {
    const items = [sup('later', { schedule: { type: 'daily', startDate: '2026-12-22' } })];
    expect(stepIds(items, {}, '2026-12-21')).toEqual([]);
    expect(stepIds(items, {}, '2026-12-22')).toEqual(['later']);
  });

  it('ad hoc (hidden item logged today, Added today on Pills): Marked as taken', () => {
    const items = [sup('adhoc', { active: false })];
    const entries = byHand('adhoc');
    expect(pillsIds(items, entries)).toEqual(['adhoc']);
    expect(ids(askGroups(items, entries, day(TODAY)).taken)).toEqual(['adhoc']);
    expect(needsAsk(items, entries, day(TODAY), { review: true })).toBe(false);
  });

  it('hidden and not taken: on neither screen', () => {
    expect(stepIds([sup('h', { active: false })], {})).toEqual([]);
  });

  it('deleted: on neither screen, even with a log that day', () => {
    const items = [sup('d', { active: false, deletedAt: '2026-12-18T08:00:00Z' })];
    expect(pillsIds(items, byHand('d'))).toEqual([]);
    expect(stepIds(items, byHand('d'))).toEqual([]);
  });

  it('plan-linked items behave like any other (the schedule decides)', () => {
    const items = [sup('plan', { planItemId: 'p1', schedule: { type: 'daily', startDate: TODAY } })];
    expect(stepIds(items, {})).toEqual(['plan']);
  });

  it('unchecking a copied row: back to Not taken yet next time the step opens', () => {
    const items = [sup('a')];
    expect(ids(askGroups(items, {}, day(TODAY)).untaken)).toEqual(['a']);
  });

  it('yesterday is asked only when nothing at all was checked that day', () => {
    const items = [sup('a'), sup('b')];
    expect(nothingCheckedOn(items, {}, day('2026-12-17'))).toBe(true);
    expect(nothingCheckedOn(items, byHand('a', '2026-12-17'), day('2026-12-17'))).toBe(false);
    expect(nothingCheckedOn([], {}, day('2026-12-17'))).toBe(false);
  });

  it('invariant: for every mix, the step lists exactly what Pills lists', () => {
    const schedules = [
      { type: 'daily', startDate: '2026-12-01' },
      { type: 'daily', startDate: '2026-12-25' },
      { type: 'interval', interval: 2, startDate: '2026-12-18' },
      { type: 'interval', interval: 2, startDate: '2026-12-17' },
      { type: 'interval', interval: 3, startDate: '2026-12-01' },
      { type: 'days', days: [1, 3, 5], startDate: '2026-12-01' },
      undefined,
    ];
    const states = [null, 'hand', 'copied', 'checked'];
    let n = 0;
    for (const k of ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']) {
      const items = []; let entries = {};
      schedules.forEach((schedule, si) => [true, false].forEach((active) => [false, true].forEach((del) => states.forEach((st) => {
        const id = `s${si}-${active}-${del}-${st}`;
        items.push(sup(id, { schedule, active: active && !del, ...(del ? { deletedAt: 'x' } : {}) }));
        const key = `${k}-${id}`;
        if (st === 'hand') entries = { ...entries, ...byHand(id, k) };
        if (st === 'copied') entries = { ...entries, ...copied(id, k) };
        if (st === 'checked') entries[key] = { date: k, itemId: id, dose: 1, taken: true, checked: 1 };
      }))));
      const g = askGroups(items, entries, day(k));
      expect(stepIds(items, entries, k)).toEqual(pillsIds(items, entries, k));
      expect(g.untaken.every((i) => !entries[`${k}-${i.id}`])).toBe(true);
      expect(g.taken.every((i) => entries[`${k}-${i.id}`])).toBe(true);
      expect(new Set([...g.untaken, ...g.taken].map((i) => i.id)).size).toBe(g.untaken.length + g.taken.length);
      n += items.length;
    }
    expect(n).toBeGreaterThan(100);
  });

  it('uses the local calendar day', () => {
    expect(pillsFor([], {}, day(TODAY)).dateKey).toBe(getDateKey(day(TODAY)));
  });
});
