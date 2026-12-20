import { describe, it, expect } from 'vitest';
import { trendPaths, sleepMonth, protocolMonth, wellbeingMonth, weekAverage, spanValue } from './homeStats';

describe('trendPaths', () => {
  it('needs two values', () => {
    expect(trendPaths([null, 5, null])).toBeNull();
  });
  it('spans the box and closes the area at the bottom', () => {
    const p = trendPaths([60, null, 70, 80]);
    expect(p.line.startsWith('M0.00')).toBe(true);
    expect(p.area.endsWith('L0.00 100 Z')).toBe(true);
  });
  it('holds the first value flat to the left edge', () => {
    const p = trendPaths([null, null, 50, 60]);
    expect(p.line.startsWith('M0.00')).toBe(true);
    expect(p.area.endsWith('L0.00 100 Z')).toBe(true);
  });
  it('stretches to the right edge when today is empty', () => {
    const p = trendPaths([50, 60, 70, null]);
    expect(p.line).toMatch(/ 100\.00 [\d.]+$/);
    expect(p.area).toContain('L100.00 100');
  });
});

describe('month series', () => {
  it('sleep ends at the latest night', () => {
    const s = sleepMonth([{ date: '2026-12-01', sleepScore: 89 }, { date: '2026-11-30', sleepScore: 75 }], new Date('2026-12-02T09:00:00'));
    expect(s).toHaveLength(30);
    expect(s.slice(-2)).toEqual([75, 89]);
  });
  it('protocol: nothing taken reads as untracked', () => {
    const items = [{ id: 'a', active: true }, { id: 'b', active: true }];
    const date = new Date('2026-12-02T09:00:00');
    const s = protocolMonth(items, { '2026-12-01-a': {} }, date);
    expect(s[28]).toBe(50);
    expect(s[29]).toBeNull();
  });
});

describe('7-day averages', () => {
  it('averages the last 7 days and compares with the days before', () => {
    const s = [...Array(23).fill(60), 70, null, 80, 90, null, 70, 80];
    expect(weekAverage(s)).toEqual({ avg: 78, days: 5, usual: 60 });
  });
  it('has no usual with under 5 earlier days', () => {
    expect(weekAverage([50, 60, 70]).usual).toBeNull();
    expect(weekAverage([null, null]).avg).toBeNull();
  });
  it('wellbeing is the mean rating over 5, skipping N/A and symptoms', () => {
    const items = [{ id: 'a', active: true, kind: 'wellbeing' }, { id: 'b', active: true, kind: 'wellbeing' }, { id: 's', active: true }];
    const entries = {
      '2026-12-02-a-morning': { severity: 4 }, '2026-12-02-a-evening': { severity: 2 },
      '2026-12-02-b-morning': { severity: -1 }, '2026-12-02-s-morning': { severity: 5 },
    };
    const w = wellbeingMonth(items, entries, 'ampm', new Date('2026-12-02T09:00:00'));
    expect(w).toHaveLength(30);
    expect(w[29]).toBe(60);
    expect(w[28]).toBeNull();
  });
});

describe('spanValue', () => {
  it('today vs yesterday, falling back to the latest of the week as stale with no change', () => {
    expect(spanValue([50, 60, 70], 1)).toEqual({ value: 70, stale: false, change: 10 });
    expect(spanValue([50, null, 70], 1)).toEqual({ value: 70, stale: false, change: null });
    expect(spanValue([50, 60, null], 1)).toEqual({ value: 60, stale: true, change: null });
    expect(spanValue([null, null], 1)).toEqual({ value: null, stale: false, change: null });
  });
  it('averages 7 or 30 days, skipping gaps, against the span before', () => {
    const s = [...Array(7).fill(50), 10, 10, 10, 60, null, 80, 30];
    expect(spanValue(s, 7)).toEqual({ value: 33, stale: false, change: -17 });
    expect(spanValue([...Array(30).fill(40), ...Array(29).fill(50), 80], 30)).toEqual({ value: 51, stale: false, change: 11 });
    expect(spanValue([...Array(29).fill(50), 80], 30).change).toBeNull();
  });
});
