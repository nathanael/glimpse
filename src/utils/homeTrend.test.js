import { describe, it, expect } from 'vitest';
import { trendPaths, sleepMonth, protocolMonth } from './homeStats';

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
