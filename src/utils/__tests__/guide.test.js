import { describe, it, expect, beforeEach } from 'vitest';
import { guideDay, guideActive, needsWelcome, hasHistory, shouldSwitchOff, firstLook, loadGuide, startGuide, markTip, tipSeen, GUIDE_KEY } from '../guide';

const store = {};
beforeEach(() => {
  Object.keys(store).forEach((k) => delete store[k]);
  globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
});

const day = (s) => new Date(`${s}T09:00:00`);

describe('first-week guide', () => {
  it('runs for seven days after the welcome', () => {
    const s = { start: '2026-12-24', welcomed: true };
    expect(guideDay(s, day('2026-12-24'))).toBe(0);
    expect(guideActive(s, day('2026-12-30'))).toBe(true);
    expect(guideActive(s, day('2026-12-31'))).toBe(false);
    expect(guideActive({ ...s, hidden: true }, day('2026-12-25'))).toBe(false);
    expect(guideActive({ ...s, welcomed: false }, day('2026-12-25'))).toBe(false);
  });

  it('asks for the welcome only once', () => {
    expect(needsWelcome({ start: '2026-12-24', welcomed: false })).toBe(true);
    expect(needsWelcome({ start: '2026-12-24', welcomed: true })).toBe(false);
    expect(needsWelcome({ off: true })).toBe(false);
    expect(needsWelcome(null)).toBe(false);
  });

  it('spots history from before a day', () => {
    expect(hasHistory([{ '2026-12-23-abc': {} }], '2026-12-24')).toBe(true);
    expect(hasHistory([{ '2026-12-24-abc': {} }, {}], '2026-12-24')).toBe(false);
    expect(hasHistory([null, { notes: 1 }], '2026-12-24')).toBe(false);
  });

  it('switches off for anyone with history, lists or a sign-in on first open', () => {
    expect(firstLook({ history: true }, day('2026-12-24')).off).toBe(true);
    delete store[GUIDE_KEY];
    expect(firstLook({ signedIn: true }, day('2026-12-24')).off).toBe(true);
    delete store[GUIDE_KEY];
    expect(firstLook({ hasLists: true }, day('2026-12-24')).off).toBe(true);
    delete store[GUIDE_KEY];
    const s = firstLook({}, day('2026-12-24'));
    expect(s).toMatchObject({ start: '2026-12-24', welcomed: false, off: false });
    expect(loadGuide()).toEqual(s);
    // A second look keeps what's stored
    expect(firstLook({ history: true }, day('2026-12-25'))).toEqual(s);
  });

  it('turns off when older data syncs in, unless started from Settings', () => {
    const maps = [{ '2026-11-02-x': {} }];
    expect(shouldSwitchOff({ start: '2026-12-24' }, maps)).toBe(true);
    expect(shouldSwitchOff({ start: '2026-12-24', forced: true }, maps)).toBe(false);
    expect(shouldSwitchOff({ start: '2026-12-24' }, [{ '2026-12-24-x': {} }])).toBe(false);
    expect(startGuide(day('2026-12-24'), true).forced).toBe(true);
  });

  it('remembers tips', () => {
    startGuide(day('2026-12-24'));
    expect(tipSeen(loadGuide(), 'pills')).toBe(false);
    markTip('pills');
    expect(tipSeen(loadGuide(), 'pills')).toBe(true);
  });
});

import { tracksOf, blocksForTracks, addTrack } from '../tracks';
describe('what someone tracks', () => {
  it('means everything when nothing was asked', () => {
    expect(tracksOf(null)).toEqual({ symptoms: true, wellbeing: true, supplements: true, habits: true });
    expect(tracksOf({ wellbeing: false }).wellbeing).toBe(false);
  });
  it('asks only what is tracked in the check-in', () => {
    const b = blocksForTracks({ symptoms: true, wellbeing: false, supplements: true, habits: false });
    expect(b.morning).toEqual({ symptoms: true, wellbeing: false, habits: false, supplements: false });
    expect(b.evening.supplements).toBe(true);
    expect(b.daily.wellbeing).toBe(false);
  });
  it('turns a list on later', () => {
    const { tracks, blocks } = addTrack({ habits: false }, 'habits', { morning: { habits: false } });
    expect(tracks.habits).toBe(true);
    expect(blocks.morning.habits).toBe(true);
    expect(blocks.evening.habits).toBe(true);
  });
});
