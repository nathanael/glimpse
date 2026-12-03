import { describe, it, expect } from 'vitest';
import { symptomsUp, flareAnswered, flareNoteLine, currentFlare, FLARE_ENDED } from '../flareCheck';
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
  it('finds active symptoms above their own normal, never wellbeing signals or hidden ones', () => {
    expect(symptomsUp(symptoms, entries, today, today).map((s) => s.id)).toEqual(['bloating']);
    const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
    expect(symptomsUp(symptoms, entries, yesterday, today)).toEqual([]);
  });

  it('writes one plain line for the day note and recognises it afterwards', () => {
    const up = [{ name: 'Bloating' }, { name: 'Reflux' }, { name: 'Brain fog' }];
    const yes = flareNoteLine({ flare: true, up, causes: ' late dinner, poor sleep ' });
    expect(yes).toBe('Flare check: in a flare (Bloating, Reflux, Brain fog above normal). Possible contributors: late dinner, poor sleep');
    expect(flareNoteLine({ flare: true, up, causes: '' })).toBe('Flare check: in a flare (Bloating, Reflux, Brain fog above normal).');
    expect(flareNoteLine({ flare: false, up })).toBe('Flare check: not a flare (Bloating, Reflux, Brain fog above normal).');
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
