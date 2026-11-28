export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export const lerp = (from: number, to: number, amount: number): number =>
  from + (to - from) * amount;

/** Smooth start and end; input and output are 0 to 1. */
export const easeInOutCubic = (p: number): number => {
  const t = clamp(p, 0, 1);
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
};

/** Fast start, soft landing; input and output are 0 to 1. */
export const easeOutCubic = (p: number): number =>
  1 - (1 - clamp(p, 0, 1)) ** 3;

/** Rounds to the nearest even integer of at least 2 (H.264 needs even sizes). */
export const toEven = (value: number): number =>
  Math.max(2, Math.round(value / 2) * 2);
