// Supplement dose units, shared by every unit picker. Teaspoons (tsp) are for powders measured
// with a spoon, like PHGG: their doses move in quarter (or eighth) teaspoons and show as fractions.
export const UNITS = ['mg', 'mcg', 'g', 'IU', 'ml', 'drops', 'caps', 'tsp'];

// Where a new dose starts, by unit
export const FIRST_DOSE = { mg: 100, mcg: 100, g: 1, IU: 1000, ml: 1, drops: 1, caps: 1, tsp: 1 };

export const SPOON_UNITS = new Set(['tsp']);
export const isSpoon = (unit) => SPOON_UNITS.has(unit);

// The measuring-spoon step for a spoon dose: eighths below one spoon, quarters up to four, halves above
export const spoonStep = (d) => (d < 1 ? 0.125 : d <= 4 ? 0.25 : 0.5);

const FRACTIONS = { 0.125: '⅛', 0.25: '¼', 0.375: '⅜', 0.5: '½', 0.625: '⅝', 0.75: '¾', 0.875: '⅞' };

/** A spoon dose as a kitchen fraction (1.25 → "1¼"), or the plain number when it isn't an eighth. */
export const fmtSpoon = (v) => {
  const n = Number(v);
  const whole = Math.floor(n + 1e-9), frac = Math.round((n - whole) * 1000) / 1000;
  if (!frac) return String(whole);
  if (!FRACTIONS[frac]) return String(Number(n.toFixed(2)));
  return `${whole || ''}${FRACTIONS[frac]}`;
};
