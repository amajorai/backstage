// Time and value formatting for the video editor, and ruler tick spacing.

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60_000;
/** Guards against 0.29999 style float errors when flooring. */
const FLOOR_EPSILON = 1e-6;

const pad2 = (value: number): string => value.toString().padStart(2, "0");

/** `m:ss.cs`, e.g. 0 is `0:00.00` and 61234 ms is `1:01.23`. Negative times show as 0. */
export const formatTime = (ms: number): string => {
  const safe = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const totalCentis = Math.floor(safe / 10 + FLOOR_EPSILON);
  const minutes = Math.floor(totalCentis / 6000);
  const seconds = Math.floor((totalCentis % 6000) / 100);
  const centis = totalCentis % 100;
  return `${minutes}:${pad2(seconds)}.${pad2(centis)}`;
};

/**
 * Ruler label for a tick. Whole seconds show as `m:ss`; finer steps add the
 * digits they need (`m:ss.d` for 100 ms steps, `m:ss.cs` below that).
 */
export const formatRulerLabel = (ms: number, stepMs: number): string => {
  const safe = Math.max(0, Math.round(ms));
  const minutes = Math.floor(safe / MS_PER_MINUTE);
  const seconds = Math.floor((safe % MS_PER_MINUTE) / MS_PER_SECOND);
  const base = `${minutes}:${pad2(seconds)}`;
  if (stepMs >= MS_PER_SECOND) {
    return base;
  }
  const fraction = safe % MS_PER_SECOND;
  if (stepMs >= 100) {
    return `${base}.${Math.floor(fraction / 100)}`;
  }
  return `${base}.${pad2(Math.floor(fraction / 10))}`;
};

/** Clip speed for a badge: `1x`, `0.5x`, `1.25x`. */
export const formatSpeed = (speed: number): string =>
  `${Number(speed.toFixed(2))}x`;

/** A 0..1 fraction as a whole percentage, e.g. `6%`. */
export const formatPercent = (fraction: number): string =>
  `${Math.round(fraction * 100)}%`;

export interface RulerSteps {
  /** Distance between labelled ticks. */
  majorMs: number;
  /** Distance between small unlabelled ticks; divides `majorMs`. */
  minorMs: number;
}

/** `[majorMs, minorMs]`, from the finest to the coarsest. */
const RULER_STEPS: readonly (readonly [number, number])[] = [
  [10, 2],
  [20, 5],
  [50, 10],
  [100, 20],
  [200, 50],
  [500, 100],
  [1000, 200],
  [2000, 500],
  [5000, 1000],
  [10_000, 2000],
  [15_000, 5000],
  [30_000, 5000],
  [60_000, 10_000],
  [120_000, 30_000],
  [300_000, 60_000],
  [600_000, 120_000],
  [1_800_000, 300_000],
  [3_600_000, 600_000],
];

/** Labels closer than this (in CSS pixels) would overlap. */
export const MIN_RULER_LABEL_PX = 72;

/**
 * Tick spacing for a timeline drawn at `pxPerSecond`: the finest major step
 * whose labels are at least `minLabelPx` apart.
 */
export const rulerSteps = (
  pxPerSecond: number,
  minLabelPx: number = MIN_RULER_LABEL_PX
): RulerSteps => {
  const safe = pxPerSecond > 0 ? pxPerSecond : 1;
  for (const [majorMs, minorMs] of RULER_STEPS) {
    if ((majorMs / MS_PER_SECOND) * safe >= minLabelPx) {
      return { majorMs, minorMs };
    }
  }
  const [majorMs, minorMs] = RULER_STEPS.at(-1) ?? [MS_PER_MINUTE, 10_000];
  return { majorMs, minorMs };
};

/** Length of one frame in milliseconds. */
export const frameMs = (fps: number): number =>
  MS_PER_SECOND / (fps > 0 ? fps : 30);
