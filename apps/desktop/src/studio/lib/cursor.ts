// Cursor telemetry sampler.
//
// The recorder does not draw the system cursor into the video. It writes the
// pointer path and button presses to `cursor.json`, and the compositor draws
// its own cursor from this sampler. All lookups are pure functions of source
// time: scrubbing, playback and export read the same position for the same
// time, with no state carried between frames.
//
// Smoothing is a centred moving average (not a spring), so the drawn cursor
// has no lag: it is where the real pointer was at the moment of a click.

import { clamp } from "@/studio/lib/math";
import type { CursorClick, CursorTrackFile } from "@/studio/types";

export interface CursorPoint {
  x: number;
  y: number;
}

export interface CursorSampler {
  readonly hasData: boolean;
  readonly durationMs: number;
  /** Left, right and middle presses, sorted by time. */
  readonly presses: readonly CursorClick[];
  /** Pointer position at a source time (linear between samples). */
  raw: (sourceMs: number) => CursorPoint;
  /** Average pointer position over a window centred on a source time. */
  smooth: (sourceMs: number, windowMs: number) => CursorPoint;
  /** Presses with `fromMs <= t < toMs`. */
  pressesBetween: (fromMs: number, toMs: number) => CursorClick[];
  /** The press closest in time to `sourceMs`, or null when there is none. */
  nearestPress: (sourceMs: number) => CursorClick | null;
  /** True while the left button is held. */
  isPressed: (sourceMs: number) => boolean;
  /** Milliseconds the pointer has rested at `sourceMs`. */
  idleFor: (sourceMs: number) => number;
}

/** Resampling grid: 120 Hz covers 60 fps export at half speed. */
const GRID_STEP_MS = 1000 / 120;
/** Movement below this (as a fraction of the captured area) counts as resting. */
const IDLE_EPSILON = 0.0015;
const CENTER: CursorPoint = { x: 0.5, y: 0.5 };

const EMPTY_SAMPLER: CursorSampler = {
  hasData: false,
  durationMs: 0,
  presses: [],
  raw: () => CENTER,
  smooth: () => CENTER,
  pressesBetween: () => [],
  nearestPress: () => null,
  isPressed: () => false,
  idleFor: () => 0,
};

/** Index of the first element with `time >= target` (array sorted by time). */
const lowerBound = <T>(
  items: readonly T[],
  target: number,
  timeOf: (item: T) => number
): number => {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (timeOf(items[mid]) < target) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
};

const moveTime = (move: [number, number, number]): number => move[0];
const clickTime = (click: CursorClick): number => click.t;

interface Grid {
  xs: Float32Array;
  ys: Float32Array;
  /** Prefix sums: `sumX[i]` is the sum of `xs[0..i-1]`. */
  sumX: Float64Array;
  sumY: Float64Array;
  /** Time of the last real movement at or before each grid point. */
  lastMoveMs: Float32Array;
}

const buildGrid = (
  moves: readonly [number, number, number][],
  durationMs: number
): Grid => {
  const count = Math.max(2, Math.ceil(durationMs / GRID_STEP_MS) + 1);
  const xs = new Float32Array(count);
  const ys = new Float32Array(count);
  const sumX = new Float64Array(count + 1);
  const sumY = new Float64Array(count + 1);
  const lastMoveMs = new Float32Array(count);

  let moveIndex = 0;
  let restingSince = moves[0][0];
  for (let i = 0; i < count; i++) {
    const t = i * GRID_STEP_MS;
    while (moveIndex < moves.length - 1 && moves[moveIndex + 1][0] <= t) {
      moveIndex++;
    }
    const current = moves[moveIndex];
    const next = moves[Math.min(moveIndex + 1, moves.length - 1)];
    const span = next[0] - current[0];
    const amount = span > 0 ? clamp((t - current[0]) / span, 0, 1) : 0;
    xs[i] = current[1] + (next[1] - current[1]) * amount;
    ys[i] = current[2] + (next[2] - current[2]) * amount;

    if (i > 0) {
      const moved =
        Math.abs(xs[i] - xs[i - 1]) > IDLE_EPSILON ||
        Math.abs(ys[i] - ys[i - 1]) > IDLE_EPSILON;
      if (moved) {
        restingSince = t;
      }
    }
    lastMoveMs[i] = restingSince;
    sumX[i + 1] = sumX[i] + xs[i];
    sumY[i + 1] = sumY[i] + ys[i];
  }
  return { xs, ys, sumX, sumY, lastMoveMs };
};

/** Running integral of a grid at a fractional index, continuous in `position`. */
const integralAt = (
  sums: Float64Array,
  values: Float32Array,
  position: number
): number => {
  const bounded = clamp(position, 0, values.length);
  const index = Math.min(Math.floor(bounded), values.length - 1);
  return sums[index] + (bounded - index) * values[index];
};

const boxAverage = (
  grid: Grid,
  centerMs: number,
  windowMs: number
): CursorPoint => {
  const count = grid.xs.length;
  const from = clamp((centerMs - windowMs / 2) / GRID_STEP_MS, 0, count);
  const to = clamp((centerMs + windowMs / 2) / GRID_STEP_MS, 0, count);
  const width = to - from;
  if (width < 1e-6) {
    const index = clamp(Math.round(centerMs / GRID_STEP_MS), 0, count - 1);
    return { x: grid.xs[index], y: grid.ys[index] };
  }
  return {
    x:
      (integralAt(grid.sumX, grid.xs, to) -
        integralAt(grid.sumX, grid.xs, from)) /
      width,
    y:
      (integralAt(grid.sumY, grid.ys, to) -
        integralAt(grid.sumY, grid.ys, from)) /
      width,
  };
};

const collectPresses = (clicks: CursorTrackFile["clicks"]): CursorClick[] => {
  const presses: CursorClick[] = [];
  for (const [t, x, y, button, pressed] of clicks) {
    if (pressed === 1) {
      presses.push({ t, x, y, button });
    }
  }
  return presses.sort((a, b) => a.t - b.t);
};

/** `[pressMs, releaseMs]` spans of the left button, sorted by time. */
const collectLeftHolds = (
  clicks: CursorTrackFile["clicks"],
  durationMs: number
): [number, number][] => {
  const holds: [number, number][] = [];
  let pressedAt: number | null = null;
  const sorted = [...clicks].sort((a, b) => a[0] - b[0]);
  for (const [t, , , button, pressed] of sorted) {
    if (button !== "left") {
      continue;
    }
    if (pressed === 1 && pressedAt === null) {
      pressedAt = t;
    } else if (pressed === 0 && pressedAt !== null) {
      holds.push([pressedAt, t]);
      pressedAt = null;
    }
  }
  if (pressedAt !== null) {
    holds.push([pressedAt, durationMs]);
  }
  return holds;
};

/**
 * Builds a sampler for a cursor track. `durationMs` is the length of the
 * screen recording. A missing or empty track gives a sampler with
 * `hasData === false` that reports the centre of the frame.
 */
export const createCursorSampler = (
  track: CursorTrackFile | null | undefined,
  durationMs: number
): CursorSampler => {
  if (!track || track.moves.length === 0) {
    return EMPTY_SAMPLER;
  }
  const moves = [...track.moves].sort((a, b) => a[0] - b[0]);
  const lastMoveTime = moves.at(-1)?.[0] ?? 0;
  const totalMs = Math.max(durationMs, lastMoveTime, GRID_STEP_MS);
  const grid = buildGrid(moves, totalMs);
  const presses = collectPresses(track.clicks);
  const holds = collectLeftHolds(track.clicks, totalMs);

  const raw = (sourceMs: number): CursorPoint => {
    const t = clamp(sourceMs, moves[0][0], lastMoveTime);
    const upper = lowerBound(moves, t, moveTime);
    const next = moves[Math.min(upper, moves.length - 1)];
    const previous = moves[Math.max(0, upper - 1)];
    const span = next[0] - previous[0];
    const amount = span > 0 ? clamp((t - previous[0]) / span, 0, 1) : 0;
    return {
      x: previous[1] + (next[1] - previous[1]) * amount,
      y: previous[2] + (next[2] - previous[2]) * amount,
    };
  };

  const smooth = (sourceMs: number, windowMs: number): CursorPoint => {
    if (windowMs <= GRID_STEP_MS) {
      return raw(sourceMs);
    }
    // Three overlapping half-width boxes approximate a triangle window: the
    // result has no corners where a single box average would have them.
    const half = windowMs / 2;
    const quarter = windowMs / 4;
    const before = boxAverage(grid, sourceMs - quarter, half);
    const centre = boxAverage(grid, sourceMs, half);
    const after = boxAverage(grid, sourceMs + quarter, half);
    return {
      x: (before.x + 2 * centre.x + after.x) / 4,
      y: (before.y + 2 * centre.y + after.y) / 4,
    };
  };

  const pressesBetween = (fromMs: number, toMs: number): CursorClick[] => {
    const start = lowerBound(presses, fromMs, clickTime);
    const end = lowerBound(presses, toMs, clickTime);
    return presses.slice(start, end);
  };

  const nearestPress = (sourceMs: number): CursorClick | null => {
    if (presses.length === 0) {
      return null;
    }
    const upper = lowerBound(presses, sourceMs, clickTime);
    const after = presses[Math.min(upper, presses.length - 1)];
    const before = presses[Math.max(0, upper - 1)];
    return Math.abs(after.t - sourceMs) < Math.abs(before.t - sourceMs)
      ? after
      : before;
  };

  const isPressed = (sourceMs: number): boolean => {
    for (const [from, to] of holds) {
      if (sourceMs < from) {
        return false;
      }
      if (sourceMs <= to) {
        return true;
      }
    }
    return false;
  };

  const idleFor = (sourceMs: number): number => {
    const index = clamp(
      Math.floor(sourceMs / GRID_STEP_MS),
      0,
      grid.lastMoveMs.length - 1
    );
    return Math.max(0, sourceMs - grid.lastMoveMs[index]);
  };

  return {
    hasData: true,
    durationMs: totalMs,
    presses,
    raw,
    smooth,
    pressesBetween,
    nearestPress,
    isPressed,
    idleFor,
  };
};
