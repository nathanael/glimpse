import { describe, it, expect, beforeEach } from 'vitest';
import { loadShortcuts, saveShortcuts, DEFAULT_SHORTCUTS } from '../homeShortcuts';

let store = {};
beforeEach(() => {
  store = {};
  globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
});

describe('home shortcuts', () => {
  it('defaults to Check-in, Pills, Flare, Day\'s note, Manage', () => {
    expect(DEFAULT_SHORTCUTS).toEqual(['checkin', 'pills', 'flare', 'note', 'manage']);
    expect(loadShortcuts()).toEqual(DEFAULT_SHORTCUTS);
  });
  it('puts Flare third once on a device with saved buttons; swapping it out later sticks', () => {
    saveShortcuts(['checkin', 'pills', 'bp', 'note', 'manage']);
    expect(loadShortcuts()).toEqual(['checkin', 'pills', 'flare', 'note', 'manage']);
    saveShortcuts(['checkin', 'pills', 'bp', 'note', 'manage']);
    expect(loadShortcuts()).toEqual(['checkin', 'pills', 'bp', 'note', 'manage']);
  });
  it('leaves Flare where it is if already on Home', () => {
    saveShortcuts(['flare', 'pills', 'bp', 'note', 'manage']);
    expect(loadShortcuts()).toEqual(['flare', 'pills', 'bp', 'note', 'manage']);
  });
});
