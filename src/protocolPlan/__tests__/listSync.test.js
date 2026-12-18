import { describe, it, expect } from 'vitest';
import { syncedStart, scheduleFixes, relinks } from '../listSync';
import { askGroups } from '../../utils/checkinPills';

const TODAY = '2026-12-18';
const def = (id, start, extra = {}) => ({ id, name: id, active: true, schedule: { type: 'daily', startDate: start }, history: [{ type: 'created', timestamp: '2026-12-10T09:00:00Z' }], ...extra });
const plan = (itemId, defId, startDate, extra = {}) => ({ itemId, startDate, status: 'active', linked: { kind: 'supplement', id: defId }, ...extra });
const onPills = (items, k) => { const g = askGroups(items, {}, new Date(`${k}T12:00:00`)); return [...g.untaken, ...g.taken].map((i) => i.id); };
const apply = (items, fixes) => items.map((i) => { const f = fixes.find((x) => x.id === i.id); return f ? { ...i, schedule: f.schedule } : i; });

describe('plan dates → the list (and so Pills and the check-in)', () => {
  it('start moved into the future: off Pills now, back on by itself on the new start', () => {
    const items = [def('a', '2026-12-10')];
    const fixed = apply(items, scheduleFixes(items, [plan('p', 'a', '2026-12-22')], TODAY));
    expect(fixed[0].schedule.startDate).toBe('2026-12-22');
    expect(fixed[0].active).toBe(true);
    expect(onPills(fixed, TODAY)).toEqual([]);
    expect(onPills(fixed, '2026-12-21')).toEqual([]);
    expect(onPills(fixed, '2026-12-22')).toEqual(['a']);
  });

  it('future start moved again (earlier or later): follows it', () => {
    const items = [def('a', '2026-12-22')];
    expect(syncedStart(items[0], plan('p', 'a', '2026-12-20'), TODAY)).toBe('2026-12-20');
    expect(syncedStart(items[0], plan('p', 'a', '2026-12-30'), TODAY)).toBe('2026-12-30');
  });

  it('start pulled back to today: on Pills today', () => {
    const items = [def('a', '2026-12-22')];
    const fixed = apply(items, scheduleFixes(items, [plan('p', 'a', TODAY)], TODAY));
    expect(onPills(fixed, TODAY)).toEqual(['a']);
  });

  it('start pulled back into the past: on now, but never before the item was made (no fake missed days)', () => {
    const items = [def('a', '2026-12-22')];
    expect(syncedStart(items[0], plan('p', 'a', '2026-12-01'), TODAY)).toBe('2026-12-10');
  });

  it('running item: its past is left alone', () => {
    const items = [def('a', '2026-10-26')];
    expect(scheduleFixes(items, [plan('p', 'a', '2026-11-21')], TODAY)).toEqual([]);
  });

  it('every 2 days moved to a new start: counts from the new start', () => {
    const items = [def('alt', '2026-12-10', { schedule: { type: 'interval', interval: 2, startDate: '2026-12-10' } })];
    const fixed = apply(items, scheduleFixes(items, [plan('p', 'alt', '2026-12-21')], TODAY));
    expect(fixed[0].schedule).toEqual({ type: 'interval', interval: 2, startDate: '2026-12-21' });
    expect(onPills(fixed, '2026-12-21')).toEqual(['alt']);
    expect(onPills(fixed, '2026-12-22')).toEqual([]);
    expect(onPills(fixed, '2026-12-23')).toEqual(['alt']);
  });

  it('ended, removed from the plan, undated, habits, deleted items: untouched', () => {
    const d = def('a', '2026-12-10');
    expect(syncedStart(d, plan('p', 'a', '2026-12-22', { status: 'ended' }), TODAY)).toBeNull();
    expect(syncedStart(d, plan('p', 'a', '2026-12-22', { deleted: true }), TODAY)).toBeNull();
    expect(syncedStart(d, plan('p', 'a', null), TODAY)).toBeNull();
    expect(syncedStart(d, { ...plan('p', 'a', '2026-12-22'), linked: { kind: 'factor', id: 'a' } }, TODAY)).toBeNull();
    expect(syncedStart({ ...d, deletedAt: 'x' }, plan('p', 'a', '2026-12-22'), TODAY)).toBeNull();
  });

  it('only the linked supplement moves', () => {
    const items = [def('a', '2026-12-10'), def('b', '2026-12-10')];
    const fixes = scheduleFixes(items, [plan('p', 'a', '2026-12-22')], TODAY);
    expect(fixes.map((f) => f.id)).toEqual(['a']);
  });

  it('idempotent: once in step, nothing more to change', () => {
    const items = [def('a', '2026-12-10')];
    const p = [plan('p', 'a', '2026-12-22')];
    expect(scheduleFixes(apply(items, scheduleFixes(items, p, TODAY)), p, TODAY)).toEqual([]);
  });
});

describe('plan link repair', () => {
  it('plan points at a hidden copy while the live one carries the plan id: relink to the live one', () => {
    const items = [def('old', '2026-12-06', { active: false, planItemId: 'p' }), def('new', TODAY, { planItemId: 'p' })];
    expect(relinks(items, [plan('p', 'old', TODAY)])).toEqual([{ itemId: 'p', linked: { kind: 'supplement', id: 'new' } }]);
  });
  it('linked item is fine, or nothing live to point at: leave it', () => {
    expect(relinks([def('a', TODAY, { planItemId: 'p' })], [plan('p', 'a', TODAY)])).toEqual([]);
    expect(relinks([def('a', TODAY, { active: false, planItemId: 'p' })], [plan('p', 'a', TODAY)])).toEqual([]);
    expect(relinks([def('a', TODAY, { active: false }), def('b', TODAY)], [plan('p', 'a', TODAY)])).toEqual([]);
  });
});
