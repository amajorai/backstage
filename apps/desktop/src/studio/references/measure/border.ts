// The still border around a moving picture: how wide, which background, how
// round the corners. The border has to stay the same in most stills, lie on
// one colour or even gradient, and end in a sharp line on all its sides;
// a soft shadow on it is allowed. Pure.

import { median, quantile } from "@/studio/references/measure/numbers";
import {
  channelDistance,
  type PixelRect,
} from "@/studio/references/measure/pixels";
import {
  fitPlane,
  type Plane,
  type PlaneSample,
  planeAt,
  planeBackground,
} from "@/studio/references/measure/plane";
import { type StillMap, usualAt } from "@/studio/references/measure/still-map";
import type { LayoutFinding } from "@/studio/references/types";

export interface Border {
  /** Where the picture is, in pixels of the still. */
  rect: PixelRect;
  /** As `FrameStyle.padding`. 0 for bars on two sides only. */
  padding: number;
  /** As `FrameStyle.radius`. */
  radius: number;
  background: LayoutFinding["background"];
  confidence: number;
}

type Side = "left" | "right" | "top" | "bottom";

const ALL_SIDES: readonly Side[] = ["left", "right", "top", "bottom"];
/** A pixel that has its usual colour in this share of the stills is still. */
const STILL = 0.6;
const TOLERANCE = 14;
/** Any still pixel passes, for a picture as the background. */
const ANY_COLOUR = 255;
/** Brightness step that ends a border; a soft shadow has smaller ones. */
const SHARP_STEP = 12;
const STILL_WEIGHT = 80;

const shortSide = (map: StillMap) => Math.min(map.width, map.height);

/** A pixel `depth` in from a side, `along` (0 to 1) that side. */
const sidePixel = (
  map: StillMap,
  side: Side,
  depth: number,
  along: number
): { x: number; y: number } => {
  const { width, height } = map;
  const x = Math.min(width - 1, Math.round(along * (width - 1)));
  const y = Math.min(height - 1, Math.round(along * (height - 1)));
  switch (side) {
    case "left":
      return { x: depth, y };
    case "right":
      return { x: width - 1 - depth, y };
    case "top":
      return { x, y: depth };
    default:
      return { x, y: height - 1 - depth };
  }
};

const isStill = (map: StillMap, x: number, y: number): boolean =>
  map.still[y * map.width + x] >= STILL;

const isOnPlane = (
  map: StillMap,
  plane: Plane,
  tolerance: number,
  x: number,
  y: number
): boolean =>
  isStill(map, x, y) &&
  (tolerance >= ANY_COLOUR ||
    channelDistance(
      usualAt(map, x, y),
      planeAt(plane, x / (map.width - 1) - 0.5, y / (map.height - 1) - 0.5)
    ) <= tolerance);

/** On the plane, or the plane made darker by the picture's shadow. */
const isShaded = (
  map: StillMap,
  plane: Plane,
  x: number,
  y: number
): boolean => {
  if (!isStill(map, x, y)) {
    return false;
  }
  const colour = usualAt(map, x, y);
  const plain = planeAt(
    plane,
    x / (map.width - 1) - 0.5,
    y / (map.height - 1) - 0.5
  );
  const total = plain[0] + plain[1] + plain[2];
  const amount = total < 1 ? 1 : (colour[0] + colour[1] + colour[2]) / total;
  const shade = Math.min(1, Math.max(0.4, amount));
  return (
    channelDistance(colour, [
      plain[0] * shade,
      plain[1] * shade,
      plain[2] * shade,
    ]) <= TOLERANCE
  );
};

/** Still pixels right at the edge of the frame, on the given sides. */
const edgeSamples = (
  map: StillMap,
  sides: readonly Side[]
): { samples: PlaneSample[]; stillShare: number } => {
  const depth = Math.max(2, Math.round(shortSide(map) * 0.01));
  const samples: PlaneSample[] = [];
  let total = 0;
  for (const side of sides) {
    for (let step = 0; step <= 160; step += 1) {
      for (let at = 0; at < depth; at += 1) {
        const { x, y } = sidePixel(map, side, at, step / 160);
        total += 1;
        if (isStill(map, x, y)) {
          samples.push({
            u: x / (map.width - 1) - 0.5,
            v: y / (map.height - 1) - 0.5,
            colour: usualAt(map, x, y),
          });
        }
      }
    }
  }
  return { samples, stillShare: samples.length / total };
};

/** Places along the middle of a side, where no round corner reaches. */
const SPAN = Array.from({ length: 61 }, (_, index) => 0.2 + index * 0.01);

const shareAlong = (test: (along: number) => boolean): number =>
  SPAN.filter(test).length / SPAN.length;

/** How much the picture changes from one row (or column) to the next. */
const stepAt = (map: StillMap, side: Side, depth: number): number => {
  let colour = 0;
  let still = 0;
  for (const along of SPAN) {
    const here = sidePixel(map, side, depth, along);
    const before = sidePixel(map, side, depth - 1, along);
    colour += channelDistance(
      usualAt(map, here.x, here.y),
      usualAt(map, before.x, before.y)
    );
    still +=
      map.still[before.y * map.width + before.x] -
      map.still[here.y * map.width + here.x];
  }
  return (colour + STILL_WEIGHT * Math.max(0, still)) / SPAN.length;
};

/** Width of the border on one side in pixels, or null when it has no end. */
const borderWidth = (
  map: StillMap,
  plane: Plane,
  tolerance: number,
  side: Side
): number | null => {
  const along = side === "left" || side === "right" ? map.width : map.height;
  const deepest = Math.floor(along * 0.45);
  const isPlain = (depth: number, at: number) => {
    const { x, y } = sidePixel(map, side, depth, at);
    return isOnPlane(map, plane, tolerance, x, y);
  };
  let first = 1;
  while (first < deepest && shareAlong((at) => isPlain(first, at)) >= 0.9) {
    first += 1;
  }
  if (first >= deepest) {
    return null;
  }
  const reach = Math.max(4, Math.round(shortSide(map) * 0.14));
  const steps = Array.from({ length: reach }, (_, index) =>
    first + index < along ? stepAt(map, side, first + index) : 0
  );
  const strongest = Math.max(...steps);
  if (strongest < SHARP_STEP) {
    return null;
  }
  const edge =
    first +
    steps.findIndex((step) => step >= Math.max(SHARP_STEP, strongest * 0.3));
  // Past the line, most of the side has to be something else.
  const beyond = Math.min(along - 1, edge + 1);
  return shareAlong((at) => isPlain(beyond, at)) <= 0.45 ? edge : null;
};

const isEven = (a: number, b: number, short: number): boolean =>
  Math.abs(a - b) <= Math.max(2, short * 0.015, Math.max(a, b) * 0.15);

/** How far the background reaches into the corner, row by row. */
const cornerCounts = (
  test: (x: number, y: number) => boolean,
  rect: PixelRect,
  corner: { right: boolean; bottom: boolean },
  rows: number,
  most: number
): number[] =>
  Array.from({ length: rows }, (_, row) => {
    const y = corner.bottom ? rect.bottom - 2 - row : rect.top + 1 + row;
    let count = 0;
    while (
      count < most &&
      test(corner.right ? rect.right - 1 - count : rect.left + count, y)
    ) {
      count += 1;
    }
    return count;
  });

/** Radius in pixels of the circle that fits the counts best. */
const fitRadius = (counts: readonly number[], most: number): number => {
  let best = 0;
  let bestError = Number.POSITIVE_INFINITY;
  for (let radius = 0; radius <= most; radius += 0.5) {
    let error = 0;
    for (const [row, count] of counts.entries()) {
      // Row 0 of the counts is the second row of the picture.
      const up = radius - (row + 1.5);
      const expected =
        up <= 0 ? 0 : radius - Math.sqrt(Math.max(0, radius ** 2 - up ** 2));
      error += Math.min(8, Math.abs(count - expected)) ** 2;
    }
    if (error < bestError) {
      bestError = error;
      best = radius;
    }
  }
  return best;
};

const cornerRadius = (
  map: StillMap,
  plane: Plane,
  tolerance: number,
  rect: PixelRect
): number => {
  const side = Math.min(rect.right - rect.left, rect.bottom - rect.top);
  const most = Math.floor(side / 2);
  const test = (x: number, y: number) =>
    tolerance >= ANY_COLOUR ? isStill(map, x, y) : isShaded(map, plane, x, y);
  const radii: number[] = [];
  for (const right of [false, true]) {
    for (const bottom of [false, true]) {
      const counts = cornerCounts(
        test,
        rect,
        { right, bottom },
        Math.floor(most * 0.7),
        most
      );
      // A still part of the picture in the border's colour says nothing.
      if (counts.filter((count) => count >= most).length <= 1) {
        radii.push(fitRadius(counts, most));
      }
    }
  }
  const radius = radii.length < 2 ? 0 : median(radii);
  return radius < 1.5 ? 0 : radius / side;
};

/** How busy the border itself is; a soft picture or colour is calm. */
const borderNoise = (map: StillMap, rect: PixelRect): number => {
  const steps: number[] = [];
  for (let y = 1; y < map.height; y += 3) {
    for (let x = 1; x < map.width; x += 3) {
      const isInside =
        x >= rect.left - 2 &&
        x < rect.right + 2 &&
        y >= rect.top - 2 &&
        y < rect.bottom + 2;
      if (!isInside) {
        steps.push(channelDistance(usualAt(map, x, y), usualAt(map, x - 1, y)));
      }
    }
  }
  return quantile(steps, 0.9);
};

/** Share of the picture inside that moves. */
const movingInside = (map: StillMap, rect: PixelRect): number => {
  let moving = 0;
  let total = 0;
  for (let y = rect.top; y < rect.bottom; y += 4) {
    for (let x = rect.left; x < rect.right; x += 4) {
      moving += isStill(map, x, y) ? 0 : 1;
      total += 1;
    }
  }
  return total === 0 ? 0 : moving / total;
};

const findFramed = (
  map: StillMap,
  plane: Plane,
  tolerance: number
): Border | null => {
  const widths = ALL_SIDES.map((side) =>
    borderWidth(map, plane, tolerance, side)
  );
  const [left, right, top, bottom] = widths;
  if (left === null || right === null || top === null || bottom === null) {
    return null;
  }
  const short = shortSide(map);
  const least = Math.min(left, right, top, bottom);
  if (
    !(isEven(left, right, short) && isEven(top, bottom, short)) ||
    least < Math.max(2, short * 0.01)
  ) {
    return null;
  }
  const rect = {
    left,
    top,
    right: map.width - right,
    bottom: map.height - bottom,
  };
  const moving = movingInside(map, rect);
  const isPicture = tolerance >= ANY_COLOUR;
  if (isPicture && (moving < 0.3 || borderNoise(map, rect) > 6)) {
    return null;
  }
  const sure = moving >= 0.3 ? 0.9 : 0.65;
  return {
    rect,
    padding: Math.min((left + right) / 2, (top + bottom) / 2) / short,
    radius: cornerRadius(map, plane, tolerance, rect),
    background: planeBackground(plane, map.width, map.height),
    // The editor's nearest colours stand in for a picture.
    confidence: isPicture ? 0.5 : sure,
  };
};

/** Whether the picture between two bars reaches the other two sides. */
const reachesSides = (
  map: StillMap,
  sides: readonly Side[],
  from: number,
  to: number
): boolean =>
  sides.every((side) => {
    const still = SPAN.filter((along) => {
      const { x, y } = sidePixel(map, side, 1, from + (to - from) * along);
      return isStill(map, x, y);
    });
    return still.length < SPAN.length * 0.7;
  });

/** Bars above and below, or left and right, of a picture that moves. */
const findBars = (map: StillMap): Border | null => {
  for (const sides of [
    ["top", "bottom"],
    ["left", "right"],
  ] as const) {
    const others = ALL_SIDES.filter(
      (side) => side !== sides[0] && side !== sides[1]
    );
    const length = sides[0] === "top" ? map.height : map.width;
    const { samples, stillShare } = edgeSamples(map, sides);
    const fit = stillShare < 0.95 ? null : fitPlane(samples, TOLERANCE);
    if (!fit || fit.share < 0.95) {
      continue;
    }
    const start = borderWidth(map, fit.plane, TOLERANCE, sides[0]);
    const end = borderWidth(map, fit.plane, TOLERANCE, sides[1]);
    if (
      start === null ||
      end === null ||
      !isEven(start, end, shortSide(map)) ||
      Math.min(start, end) < shortSide(map) * 0.015
    ) {
      continue;
    }
    const rect =
      sides[0] === "top"
        ? { left: 0, right: map.width, top: start, bottom: map.height - end }
        : { left: start, right: map.width - end, top: 0, bottom: map.height };
    if (
      movingInside(map, rect) >= 0.3 &&
      reachesSides(map, others, start / length, 1 - end / length)
    ) {
      return {
        rect,
        padding: 0,
        radius: 0,
        background: planeBackground(fit.plane, map.width, map.height),
        confidence: 0.8,
      };
    }
  }
  return null;
};

/** Null when the picture fills the frame, or when it can't be told. */
export const findBorder = (map: StillMap): Border | null => {
  const { samples, stillShare } = edgeSamples(map, ALL_SIDES);
  const fit = stillShare < 0.85 ? null : fitPlane(samples, TOLERANCE);
  if (!fit) {
    return findBars(map);
  }
  if (fit.share >= 0.85) {
    return findFramed(map, fit.plane, TOLERANCE) ?? findBars(map);
  }
  return stillShare >= 0.95 ? findFramed(map, fit.plane, ANY_COLOUR) : null;
};
