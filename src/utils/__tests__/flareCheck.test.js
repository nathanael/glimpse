import { describe, it, expect } from 'vitest';
import { flarePrompt, unusualToday, flareAnswered, flareNoteLine, currentFlare, FLARE_ENDED, flarePeriods, checkinFlareAsk, stillFlaringLine } from '../flareCheck';
import { getDateKey } from '../helpers';

const today = new Date(2026, 10, 22);
const day = (n) => { const d = new Date(today); d.setDate(d.getDate() + n); return getDateKey(d); };
const symptoms = [
  { id: 'bloating', name: 'Bloating', active: true },
  { id: 'reflux', name: 'Reflux', active: true },
  { id: 'calm', name: 'Calm body', active: true, kind: 'wellbeing' },
  { id: 'old', name: 'Old', active: false },
];
const entries = {};
const log = (id, n, severity) => { entries[`${day(n)}-${id}-morning`] = { severity }; };
for (let n = -30; n < 0; n++) { log('bloating', n, 1); log('reflux', n, 1); log('calm', n, 1); log('old', n, 1); }
log('bloating', 0, 4); log('reflux', 0, 1); log('calm', 0, 5); log('old', 0, 5);

describe('flare check', () => {
  it('lists only active items clearly worse than their own last 30 days', () => {
    expect(unusualToday(symptoms, entries, today).map((s) => s.id)).toEqual(['bloating']);
    const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
    expect(unusualToday(symptoms, entries, yesterday)).toEqual([]);
  });

  it('asks when two of irritability, low mood and brain fog show up, using the worst check-in of the day', () => {
    const list = [
      { id: 'irr', name: 'Irritability', active: true },
      { id: 'mood', name: 'Mood', active: true, kind: 'wellbeing' },
      { id: 'fog', name: 'Brain fog', active: true },
      { id: 'pr', name: 'Penile retraction', active: true },
      { id: 'dys', name: 'Dysphagia', active: true },
    ];
    const e = {};
    const put = (id, n, p, severity) => { e[`${day(n)}-${id}-${p}`] = { severity }; };
    for (let n = -30; n < 0; n++) { put('irr', n, 'morning', 0); put('mood', n, 'morning', 3); put('fog', n, 'morning', 1); put('pr', n, 'morning', 3); put('dys', n, 'morning', 2); }
    // usual-for-him ratings today: high but normal, so never listed
    put('pr', 0, 'morning', 3); put('dys', 0, 'morning', 2); put('fog', 0, 'morning', 1);
    put('irr', 0, 'morning', 1); put('irr', 0, 'evening', 4);
    put('mood', 0, 'morning', 3); put('mood', 0, 'evening', 1);
    const p = flarePrompt(list, e, today);
    expect(p.due).toBe(true);
    expect(p.signals).toEqual(['high irritability', 'low mood']);
    expect(p.up.map((s) => s.id)).toEqual(['irr', 'mood']);
    expect(flareNoteLine({ flare: true, up: p.up })).toBe('Flare check: in a flare (unusual for me: Irritability, low mood).');
    put('mood', 0, 'evening', 3);
    expect(flarePrompt(list, e, today).due).toBe(false);
    put('fog', 0, 'evening', 3);
    expect(flarePrompt(list, e, today).signals).toEqual(['high irritability', 'brain fog']);
  });

  it('writes one plain line for the day note and recognises it afterwards', () => {
    const up = [{ name: 'Bloating' }, { name: 'Reflux' }, { name: 'Brain fog' }];
    const yes = flareNoteLine({ flare: true, up, causes: ' late dinner, poor sleep ' });
    expect(yes).toBe('Flare check: in a flare (unusual for me: Bloating, Reflux, Brain fog). Possible contributors: late dinner, poor sleep');
    expect(flareNoteLine({ flare: true, up, causes: '' })).toBe('Flare check: in a flare (unusual for me: Bloating, Reflux, Brain fog).');
    expect(flareNoteLine({ flare: false, up })).toBe('Flare check: not a flare (unusual for me: Bloating, Reflux, Brain fog).');
    expect(flareAnswered(`Slept badly\n${yes}`)).toBe(true);
    expect(flareAnswered('Slept badly')).toBe(false);
    expect(flareAnswered(undefined)).toBe(false);
  });
});

describe('current flare', () => {
  const yes = flareNoteLine({ flare: true, up: symptoms.slice(0, 2) });
  const no = flareNoteLine({ flare: false, up: symptoms.slice(0, 2) });
  it('is on while the latest flare line says so, within the lookback', () => {
    expect(currentFlare({ [day(-2)]: { text: `slept badly\n${yes}` } }, today)).toEqual({ since: day(-2) });
    expect(currentFlare({ [day(-40)]: { text: yes } }, today)).toBeNull();
    expect(currentFlare({}, today)).toBeNull();
  });
  it('ends with an ended line or a later "not a flare"', () => {
    expect(currentFlare({ [day(-2)]: { text: yes }, [day(0)]: { text: FLARE_ENDED } }, today)).toBeNull();
    expect(currentFlare({ [day(-1)]: { text: yes }, [day(0)]: { text: no } }, today)).toBeNull();
    expect(currentFlare({ [day(0)]: { text: `${FLARE_ENDED}\n${yes}` } }, today)).toEqual({ since: day(0) });
  });
});

describe('flare started by hand', () => {
  it('writes a line that turns the flare on even with nothing above normal', () => {
    const line = flareNoteLine({ flare: true, up: [], causes: 'bad sleep' });
    expect(line).toBe('Flare check: in a flare (started by hand). Possible contributors: bad sleep');
    expect(currentFlare({ [day(0)]: { text: `${FLARE_ENDED}\n${line}` } }, today)).toEqual({ since: day(0) });
  });
});

describe('flare periods', () => {
  const t = new Date(2026, 11, 12);
  const notes = {
    '2026-11-22': 'Flare check: in a flare (unusual for me: Brain fog).',
    '2026-11-24': 'Flare check: not a flare (unusual for me: Headache).',
    '2026-12-01': { text: 'Felt rough\nFlare check: in a flare (unusual for me: Anxiety).' },
    '2026-12-03': 'Flare check: in a flare (unusual for me: Brain fog).',
    '2026-12-04': 'Flare check: flare ended.\nFlare check: in a flare (started by hand).\nFlare check: flare ended.',
    '2026-12-05': 'Flare check: not a flare (unusual for me: Bloating).',
    '2026-12-12': 'Flare check: in a flare (unusual for me: Oral thrush).',
  };
  it('runs from "in a flare" to "flare ended" or the day before "not a flare", merging restarts', () => {
    expect(flarePeriods(notes, t)).toEqual([
      { start: '2026-11-22', end: '2026-11-23', ongoing: false },
      { start: '2026-12-01', end: '2026-12-04', ongoing: false },
      { start: '2026-12-12', end: '2026-12-12', ongoing: true },
    ]);
  });
  it('carries an open flare through to today', () => {
    const later = new Date(2026, 11, 15);
    expect(flarePeriods(notes, later).at(-1)).toEqual({ start: '2026-12-12', end: '2026-12-15', ongoing: true });
  });
  it('a "not a flare" on the start day still leaves a one-day flare', () => {
    expect(flarePeriods({ '2026-12-01': 'Flare check: in a flare (x).\nFlare check: not a flare (y).' }, t))
      .toEqual([{ start: '2026-12-01', end: '2026-12-01', ongoing: false }]);
  });
});

describe('flare question at check-in', () => {
  const list = [
    { id: 'mood', name: 'Mood', active: true, kind: 'wellbeing' },
    { id: 'dep', name: 'Depression', active: true },
    { id: 'irr', name: 'Irritability', active: true },
  ];
  const base = () => {
    const e = {};
    for (let n = -30; n < 0; n++) { e[`${day(n)}-mood-morning`] = { severity: 3 }; e[`${day(n)}-dep-morning`] = { severity: 0 }; e[`${day(n)}-irr-morning`] = { severity: 0 }; }
    return e;
  };
  it('asks on low mood or high depression alone', () => {
    const e = base();
    e[`${day(0)}-mood-morning`] = { severity: 1 };
    expect(flarePrompt(list, e, today)).toMatchObject({ due: true, signals: ['low mood'] });
    const d = base();
    d[`${day(0)}-dep-morning`] = { severity: 3 };
    expect(flarePrompt(list, d, today)).toMatchObject({ due: true, signals: ['high depression'] });
    const i = base();
    i[`${day(0)}-irr-morning`] = { severity: 4 };
    expect(flarePrompt(list, i, today).due).toBe(false);
  });
  it('asks "Still flaring?" at every check-in while a flare is on, from the day it started', () => {
    const notes = { [day(-2)]: { text: flareNoteLine({ flare: true, up: [] }) }, [day(-1)]: { text: stillFlaringLine([]) } };
    expect(checkinFlareAsk(list, base(), notes, today, today)).toMatchObject({ kind: 'still', since: day(-2) });
    expect(currentFlare({ ...notes, [day(0)]: { text: stillFlaringLine([{ name: 'Irritability' }]) } }, today)).toBeTruthy();
    expect(stillFlaringLine([{ name: 'Mood', kind: 'wellbeing' }])).toBe('Flare check: still in a flare (unusual for me: low mood).');
    // a past day's check-in doesn't ask about today's flare; nothing due, nothing asked
    const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
    expect(checkinFlareAsk(list, base(), notes, yesterday, today)).toBeNull();
    // not flaring: asks only when due, even if the day already has an answer
    const e = base();
    e[`${day(0)}-mood-evening`] = { severity: 0 };
    expect(checkinFlareAsk(list, e, { [day(0)]: { text: flareNoteLine({ flare: false, up: [] }) } }, today, today)).toMatchObject({ kind: 'ask', due: true });
    expect(checkinFlareAsk(list, base(), {}, today, today)).toBeNull();
  });
});
