// Fractional indexing: order keys that are plain strings and sort with `<`.
// A new key can always be made between two others without touching them, so
// inserting a clip only writes the new clip's own `order` property.
//
// Keys are base-62 fractions in (0, 1) written without the leading "0.";
// "V" is 31/62. A key never ends with "0", which keeps a key between any two
// distinct keys possible. Every function is deterministic: two peers that
// make the same edit make the same key (ties are then broken by id).

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE = DIGITS.length;
const ZERO = DIGITS[0];

const digitValue = (char: string): number => {
  const value = DIGITS.indexOf(char);
  if (value < 0) {
    throw new Error(`Invalid order key digit "${char}"`);
  }
  return value;
};

/** True for a string that is a well-formed order key. */
export const isOrderKey = (key: unknown): key is string => {
  if (typeof key !== "string" || key.length === 0 || key.endsWith(ZERO)) {
    return false;
  }
  for (const char of key) {
    if (!DIGITS.includes(char)) {
      return false;
    }
  }
  return true;
};

/** Midpoint of two fractions; `upper` null means 1. Requires lower < upper. */
const midpoint = (lower: string, upper: string | null): string => {
  if (upper !== null) {
    // Skip the shared prefix (the lower key padded with zeros).
    let shared = 0;
    while ((lower[shared] ?? ZERO) === upper[shared]) {
      shared += 1;
    }
    if (shared > 0) {
      return (
        upper.slice(0, shared) +
        midpoint(lower.slice(shared), upper.slice(shared))
      );
    }
  }
  const low = lower ? digitValue(lower[0]) : 0;
  const high = upper === null ? BASE : digitValue(upper[0]);
  if (high - low > 1) {
    return DIGITS[Math.round((low + high) / 2)];
  }
  // Neighbouring first digits: the upper key's first digit alone is between
  // them when the upper key is longer, else go one digit deeper.
  if (upper !== null && upper.length > 1) {
    return upper.slice(0, 1);
  }
  return DIGITS[low] + midpoint(lower.slice(1), null);
};

/**
 * A key strictly between `lower` and `upper`. Null means "no bound" (start or
 * end of the list). Throws when lower >= upper.
 */
export const keyBetween = (
  lower: string | null,
  upper: string | null
): string => {
  if (lower !== null && upper !== null && lower >= upper) {
    throw new Error(`Order keys out of order: ${lower} >= ${upper}`);
  }
  return midpoint(lower ?? "", upper);
};

/**
 * `count` increasing keys between two bounds, spread by bisection so their
 * length grows with log(count) instead of count.
 */
export const keysBetween = (
  lower: string | null,
  upper: string | null,
  count: number
): string[] => {
  if (count <= 0) {
    return [];
  }
  const middle = keyBetween(lower, upper);
  const before = Math.floor((count - 1) / 2);
  return [
    ...keysBetween(lower, middle, before),
    middle,
    ...keysBetween(middle, upper, count - 1 - before),
  ];
};
