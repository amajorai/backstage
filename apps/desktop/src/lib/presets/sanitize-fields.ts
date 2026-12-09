// Small readers for data that came from disk: each returns the value when it
// has the right type (and range), and the fallback otherwise. Saved presets go
// through these, so damaged or hand-edited data never reaches the editors.

export type PlainObject = Record<string, unknown>;

export const isPlainObject = (value: unknown): value is PlainObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const readObject = (value: unknown): PlainObject =>
  isPlainObject(value) ? value : {};

/** A finite number clamped to `min..max`, or the fallback. */
export const readNumber = (
  value: unknown,
  fallback: number,
  min = Number.NEGATIVE_INFINITY,
  max = Number.POSITIVE_INFINITY
): number => {
  const number =
    typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, number));
};

export const readBoolean = (value: unknown, fallback: boolean): boolean =>
  typeof value === "boolean" ? value : fallback;

export const readString = (value: unknown, fallback: string): string =>
  typeof value === "string" ? value : fallback;

/** One of the allowed values, or the fallback. */
export const readOneOf = <T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T
): T => (allowed.includes(value as T) ? (value as T) : fallback);

const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** A `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa` colour, or the fallback. */
export const readHexColor = (value: unknown, fallback: string): string =>
  typeof value === "string" && HEX_COLOR.test(value) ? value : fallback;
