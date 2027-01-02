// Whether one still is a closer look at another: the same picture, larger.
// Works on small grey copies, and only says "zoom" when a larger picture fits
// clearly better than the same picture standing still or sliding along. Pure.

import {
  lumaOf,
  type PixelRect,
  type Pixels,
} from "@/studio/references/measure/pixels";

/** A small grey copy of a still. */
export interface GreyStill {
  data: Float32Array;
  width: number;
  height: number;
}

const LONGEST_SIDE = 96;
/** A smaller picture shows too little to compare. */
const SMALLEST_SIDE = 20;

/** The average brightness of each block of pixels. */
export const greyCopy = (image: Pixels): GreyStill => {
  const shrink = Math.min(
    1,
    LONGEST_SIDE / Math.max(image.width, image.height)
  );
  const width = Math.max(1, Math.round(image.width * shrink));
  const height = Math.max(1, Math.round(image.height * shrink));
  const sums = new Float32Array(width * height);
  const counts = new Uint32Array(width * height);
  for (let y = 0; y < image.height; y += 1) {
    const row = Math.min(height - 1, Math.floor((y * height) / image.height));
    for (let x = 0; x < image.width; x += 1) {
      const column = Math.min(width - 1, Math.floor((x * width) / image.width));
      const from = (y * image.width + x) * 4;
      const to = row * width + column;
      sums[to] += lumaOf(
        image.data[from],
        image.data[from + 1],
        image.data[from + 2]
      );
      counts[to] += 1;
    }
  }
  for (let at = 0; at < sums.length; at += 1) {
    sums[at] /= Math.max(1, counts[at]);
  }
  return { data: sums, width, height };
};

/** The part inside a border; `rect` is in pixels of a `fullWidth` still. */
export const cropGrey = (
  still: GreyStill,
  rect: PixelRect,
  fullWidth: number
): GreyStill => {
  const shrink = still.width / fullWidth;
  const left = Math.max(0, Math.ceil(rect.left * shrink));
  const top = Math.max(0, Math.ceil(rect.top * shrink));
  const width = Math.min(still.width, Math.floor(rect.right * shrink)) - left;
  const height = Math.min(still.height, Math.floor(rect.bottom * shrink)) - top;
  if (width < SMALLEST_SIDE || height < SMALLEST_SIDE) {
    return still;
  }
  const data = new Float32Array(width * height);
  for (let row = 0; row < height; row += 1) {
    const from = (top + row) * still.width + left;
    data.set(still.data.subarray(from, from + width), row * width);
  }
  return { data, width, height };
};

/** Something moving in front counts, but never for more than this. */
const MOST_DIFFERENCE = 48;
/** Less than this between two stills is the same picture. */
const SAME_PICTURE = 1.2;
/** A zoom explains at least this much of what changed. */
const FITS = 0.6;
/** And clearly more than a picture that only slides along. */
const BEATS_SLIDE = 0.85;
/** Sizes tried first, each a little further from the last. */
const SIZES = [1.02, 1.05, 1.09, 1.14, 1.2, 1.27, 1.36, 1.5, 1.7, 2, 2.4];
const MAX_LOG_SIZE = Math.log(3);
const MIN_LOG_SIZE = Math.log(1.005);
const SLIDES = [
  -0.12, -0.09, -0.06, -0.03, -0.015, 0, 0.015, 0.03, 0.06, 0.09, 0.12,
];
const BEST_KEPT = 2;
const REFINE_ROUNDS = 12;
/** Not every pixel is needed to find the place. */
const COARSE_STEP = 3;
const FINE_STEP = 2;

/** How the close picture lies in the wide one. */
interface Placing {
  /** Logarithm of how much larger it is. */
  logSize: number;
  /** Where it closes in on, 0 to 1. */
  focusX: number;
  focusY: number;
}

interface Scored extends Placing {
  error: number;
}

/** Brightness between the pixels; the places are inside the picture. */
const greyAt = (still: GreyStill, x: number, y: number): number => {
  const column = Math.min(still.width - 2, Math.max(0, Math.floor(x)));
  const row = Math.min(still.height - 2, Math.max(0, Math.floor(y)));
  const right = Math.min(1, Math.max(0, x - column));
  const down = Math.min(1, Math.max(0, y - row));
  const at = row * still.width + column;
  const { data } = still;
  const top = data[at] + (data[at + 1] - data[at]) * right;
  const below = at + still.width;
  const bottom = data[below] + (data[below + 1] - data[below]) * right;
  return top + (bottom - top) * down;
};

/** Mean difference when each place of `close` is looked up in `wide`. */
const differenceOf = (
  wide: GreyStill,
  close: GreyStill,
  step: number,
  lookUp: { x: (share: number) => number; y: (share: number) => number }
): number => {
  let sum = 0;
  let count = 0;
  for (let y = 0; y < close.height; y += step) {
    const fromY = lookUp.y((y + 0.5) / close.height);
    if (fromY < 0 || fromY > 1) {
      continue;
    }
    for (let x = 0; x < close.width; x += step) {
      const fromX = lookUp.x((x + 0.5) / close.width);
      if (fromX < 0 || fromX > 1) {
        continue;
      }
      const there = greyAt(
        wide,
        fromX * wide.width - 0.5,
        fromY * wide.height - 0.5
      );
      sum += Math.min(
        MOST_DIFFERENCE,
        Math.abs(close.data[y * close.width + x] - there)
      );
      count += 1;
    }
  }
  return count === 0 ? MOST_DIFFERENCE : sum / count;
};

const placedError = (
  wide: GreyStill,
  close: GreyStill,
  { logSize, focusX, focusY }: Placing,
  step: number
): number => {
  const shown = Math.exp(-logSize);
  return differenceOf(wide, close, step, {
    x: (share) => focusX * (1 - shown) + share * shown,
    y: (share) => focusY * (1 - shown) + share * shown,
  });
};

/** The more a picture grows, the more the place it grows from matters. */
const focusPlaces = (size: number): number[] => {
  const steps = Math.min(8, 2 + Math.round((size - 1) * 10));
  return Array.from({ length: steps + 1 }, (_, index) => index / steps);
};

const roughPlaces = (wide: GreyStill, close: GreyStill): Scored[] => {
  const tried: Scored[] = [];
  for (const size of SIZES) {
    const logSize = Math.log(size);
    const places = focusPlaces(size);
    for (const focusX of places) {
      for (const focusY of places) {
        const placing = { logSize, focusX, focusY };
        tried.push({
          ...placing,
          error: placedError(wide, close, placing, COARSE_STEP),
        });
      }
    }
  }
  return tried.sort((a, b) => a.error - b.error).slice(0, BEST_KEPT);
};

const clampPlacing = ({ logSize, focusX, focusY }: Placing): Placing => ({
  logSize: Math.min(MAX_LOG_SIZE, Math.max(MIN_LOG_SIZE, logSize)),
  focusX: Math.min(1, Math.max(0, focusX)),
  focusY: Math.min(1, Math.max(0, focusY)),
});

/** Walks to a better fit in smaller and smaller steps. */
const refine = (wide: GreyStill, close: GreyStill, rough: Placing): Scored => {
  let best: Scored = {
    ...rough,
    error: placedError(wide, close, rough, FINE_STEP),
  };
  let sizeStep = 0.04;
  let focusStep = 0.15;
  for (let round = 0; round < REFINE_ROUNDS; round += 1) {
    const { logSize, focusX, focusY } = best;
    const around: Placing[] = [
      { logSize: logSize + sizeStep, focusX, focusY },
      { logSize: logSize - sizeStep, focusX, focusY },
      { logSize, focusX: focusX + focusStep, focusY },
      { logSize, focusX: focusX - focusStep, focusY },
      { logSize, focusX, focusY: focusY + focusStep },
      { logSize, focusX, focusY: focusY - focusStep },
    ];
    let moved = false;
    for (const placing of around.map(clampPlacing)) {
      const error = placedError(wide, close, placing, FINE_STEP);
      if (error < best.error) {
        best = { ...placing, error };
        moved = true;
      }
    }
    if (!moved) {
      sizeStep /= 2;
      focusStep /= 2;
    }
  }
  return best;
};

const closestFit = (wide: GreyStill, close: GreyStill): Scored => {
  const [first, ...others] = roughPlaces(wide, close).map((rough) =>
    refine(wide, close, rough)
  );
  return others.reduce(
    (best, next) => (next.error < best.error ? next : best),
    first
  );
};

/** How well a picture that slides along explains the change. */
const slideError = (before: GreyStill, after: GreyStill): number => {
  let least = MOST_DIFFERENCE;
  for (const across of SLIDES) {
    for (const down of SLIDES) {
      least = Math.min(
        least,
        differenceOf(before, after, COARSE_STEP, {
          x: (share) => share + across,
          y: (share) => share + down,
        })
      );
    }
  }
  return least;
};

export type ScaleChange =
  | { kind: "still" }
  /** Logarithm of the size change: above 0 is closer, below is further. */
  | { kind: "zoom"; logSize: number }
  /** Something else happened: a person moved, a page scrolled. */
  | { kind: "unclear" };

export const compareScale = (
  before: GreyStill,
  after: GreyStill
): ScaleChange => {
  if (before.width !== after.width || before.height !== after.height) {
    return { kind: "unclear" };
  }
  const still = differenceOf(before, after, 1, {
    x: (share) => share,
    y: (share) => share,
  });
  if (still < SAME_PICTURE) {
    return { kind: "still" };
  }
  const closer = closestFit(before, after);
  const further = closestFit(after, before);
  const best = closer.error <= further.error ? closer : further;
  if (
    best.error > still * FITS ||
    best.error > slideError(before, after) * BEATS_SLIDE
  ) {
    return { kind: "unclear" };
  }
  return {
    kind: "zoom",
    logSize: best === closer ? best.logSize : -best.logSize,
  };
};
