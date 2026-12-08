/** User-chosen visual targets in eye-span ratios; not clinical correctness. */
export type TargetRange = { lower: number; upper: number };

export type TargetRangeClassification = {
  status: 'unavailable' | 'below' | 'within' | 'above';
  /** Position and length on the fixed display scale, each in 0..1. */
  alertStart: number;
  alertFraction: number;
};

const STEP = 0.01;
const EPSILON = 1e-9;
const clamp = (value: number, lower: number, upper: number): number => Math.max(lower, Math.min(upper, value));

function validRange(range: TargetRange, max: number): boolean {
  return !!range && Number.isFinite(max) && max >= STEP
    && Number.isFinite(range.lower) && Number.isFinite(range.upper)
    && range.lower >= 0 && range.upper <= max
    && range.upper - range.lower >= STEP - EPSILON;
}

/**
 * Move one slider in 0.01 steps while retaining the other bound and a minimum
 * 0.01 gap. Invalid input leaves the range unchanged. A fresh object is returned
 * so callers cannot accidentally mutate the previous range.
 */
export function updateTargetRange(
  range: TargetRange,
  bound: 'lower' | 'upper',
  value: number,
  max: number,
): TargetRange {
  const next = { ...range };
  if (!validRange(range, max) || !Number.isFinite(value) || (bound !== 'lower' && bound !== 'upper')) return next;
  // Integer step limits also preserve the gap when a caller supplies a bound
  // between slider ticks, or a maximum that is not an exact multiple of 0.01.
  const minimum = bound === 'lower' ? 0 : Math.ceil((range.lower + STEP - EPSILON) * 100);
  const maximum = Math.floor(((bound === 'lower' ? range.upper - STEP : max) + EPSILON) * 100);
  if (minimum > maximum) return next;
  const requested = Math.round((clamp(value, 0, max) + EPSILON) * 100);
  next[bound] = clamp(requested, minimum, maximum) / 100;
  return next;
}

/**
 * Classify the raw ratio, with inclusive bounds. The coloured alert segment is
 * only the shortfall/excess between the current value and the closest bound.
 * Display clipping never changes the raw classification: an above-max value
 * remains 'above', even when upper=max leaves zero room for an alert segment.
 */
export function classifyTargetRange(
  value: number | null | undefined,
  range: TargetRange,
  max: number,
): TargetRangeClassification {
  if (typeof value !== 'number' || !Number.isFinite(value) || !validRange(range, max)) {
    return { status: 'unavailable', alertStart: 0, alertFraction: 0 };
  }
  const fraction = (raw: number): number => clamp(raw / max, 0, 1);
  if (value < range.lower - EPSILON) {
    const start = fraction(value);
    return { status: 'below', alertStart: start, alertFraction: fraction(range.lower) - start };
  }
  if (value > range.upper + EPSILON) {
    const start = fraction(range.upper);
    return { status: 'above', alertStart: start, alertFraction: fraction(value) - start };
  }
  return { status: 'within', alertStart: 0, alertFraction: 0 };
}
