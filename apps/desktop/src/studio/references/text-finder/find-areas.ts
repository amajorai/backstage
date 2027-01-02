// Where the words are. The detection model (PP-OCR, DB) gives for every pixel
// how likely it lies in the core of a line of text; every patch of likely
// pixels is one piece of text, and grows back to its full size here. Pure.

import type {
  Area,
  Scaling,
  Size,
} from "@/studio/references/text-finder/picture";

// The settings that belong to the model, from its `inference.yml`.
export const DETECTION_SCALING: Scaling = {
  mean: [0.485, 0.456, 0.406],
  spread: [0.229, 0.224, 0.225],
};
const LEAST_LIKELY = 0.2;
const LEAST_LIKELY_PATCH = 0.4;
const GROWTH = 1.4;

/** The model halves the picture five times. */
const SIDE_STEP = 32;
/** Stills are at most 640; a larger picture is made smaller. */
const LONGEST_SIDE = 960;
/** Smaller patches are specks. */
const LEAST_PATCH_SIDE = 3;

/** The size at which the model looks at a picture. */
export const detectionSize = ({ width, height }: Size): Size => {
  const scale = Math.min(1, LONGEST_SIDE / Math.max(width, height));
  const toSide = (side: number) =>
    Math.max(SIDE_STEP, Math.round((side * scale) / SIDE_STEP) * SIDE_STEP);
  return { width: toSide(width), height: toSide(height) };
};

/** How likely every pixel is part of a word, row after row. */
export interface LikelyMap extends Size {
  data: Float32Array;
}

interface Scan {
  map: LikelyMap;
  seen: Uint8Array;
  /** Pixels of this patch whose neighbours are still to be looked at. */
  waiting: Int32Array;
}

const addNeighbours = (
  { map, seen, waiting }: Scan,
  x: number,
  y: number,
  waitingCount: number
): number => {
  let count = waitingCount;
  const lastRow = Math.min(map.height - 1, y + 1);
  const lastColumn = Math.min(map.width - 1, x + 1);
  for (let row = Math.max(0, y - 1); row <= lastRow; row += 1) {
    for (let column = Math.max(0, x - 1); column <= lastColumn; column += 1) {
      const at = row * map.width + column;
      if (seen[at] === 0 && map.data[at] > LEAST_LIKELY) {
        seen[at] = 1;
        waiting[count] = at;
        count += 1;
      }
    }
  }
  return count;
};

/** The patch around one pixel, and how likely it is on average. */
const followPatch = (
  scan: Scan,
  start: number
): { area: Area; likely: number } => {
  const { map, seen, waiting } = scan;
  const area: Area = { left: map.width, top: map.height, right: 0, bottom: 0 };
  let sum = 0;
  let pixels = 0;
  let count = 1;
  waiting[0] = start;
  seen[start] = 1;
  while (count > 0) {
    count -= 1;
    const at = waiting[count];
    const x = at % map.width;
    const y = (at - x) / map.width;
    sum += map.data[at];
    pixels += 1;
    area.left = Math.min(area.left, x);
    area.top = Math.min(area.top, y);
    area.right = Math.max(area.right, x + 1);
    area.bottom = Math.max(area.bottom, y + 1);
    count = addNeighbours(scan, x, y, count);
  }
  return { area, likely: sum / pixels };
};

/**
 * The model marks text smaller than it is, so that lines stay apart. This
 * undoes it: the same distance on every side, from the size of the patch.
 */
export const growArea = (area: Area, limits: Size): Area => {
  const width = area.right - area.left;
  const height = area.bottom - area.top;
  const distance = (width * height * GROWTH) / (2 * (width + height));
  return {
    left: Math.max(0, area.left - distance),
    top: Math.max(0, area.top - distance),
    right: Math.min(limits.width, area.right + distance),
    bottom: Math.min(limits.height, area.bottom + distance),
  };
};

/** The pieces of text in a map, in pixels of a picture of size `target`. */
export const findAreas = (map: LikelyMap, target: Size): Area[] => {
  const pixels = map.width * map.height;
  const scan: Scan = {
    map,
    seen: new Uint8Array(pixels),
    waiting: new Int32Array(pixels),
  };
  const across = target.width / map.width;
  const down = target.height / map.height;
  const areas: Area[] = [];
  for (let at = 0; at < pixels; at += 1) {
    if (scan.seen[at] === 0 && map.data[at] > LEAST_LIKELY) {
      const { area, likely } = followPatch(scan, at);
      const side = Math.min(area.right - area.left, area.bottom - area.top);
      if (side >= LEAST_PATCH_SIDE && likely >= LEAST_LIKELY_PATCH) {
        const grown = growArea(area, map);
        areas.push({
          left: grown.left * across,
          top: grown.top * down,
          right: grown.right * across,
          bottom: grown.bottom * down,
        });
      }
    }
  }
  return areas;
};
