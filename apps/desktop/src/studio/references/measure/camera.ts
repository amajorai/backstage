// A small camera picture in a corner. Its outline stays in one place while
// what is inside keeps moving, so this looks for a circle or a rectangle of
// lasting edges near each corner. Panels of a screen recording have lasting
// edges too: those are full of more edges inside, or nothing moves in them.
// Pure.

import { mean } from "@/studio/references/measure/numbers";
import { lumaOf, type Pixels } from "@/studio/references/measure/pixels";
import type { StillMap } from "@/studio/references/measure/still-map";
import type { LayoutFinding } from "@/studio/references/types";

export interface CameraPicture {
  value: NonNullable<LayoutFinding["camera"]>;
  confidence: number;
}

type Corner = NonNullable<LayoutFinding["camera"]>["corner"];

const CORNERS: readonly Corner[] = [
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
];
/** Sizes looked for, as `CameraSettings.size`. */
const SMALLEST = 0.08;
const LARGEST = 0.5;
/** Farthest from the edges of the frame, as a share of the shorter side. */
const MOST_MARGIN = 0.14;
const COARSE_STEP = 3;
const COARSE_SCORE = 0.55;
const CIRCLE_SCORE = 0.65;
const BOX_SCORE = 0.75;
/** How much weaker the edges just inside the outline have to be. */
const ABOVE_INSIDE = 0.25;
/** With fewer, chance edges look lasting. */
const MIN_STILLS = 8;

interface Kind {
  round: boolean;
  /** Width over height. */
  aspect: number;
}

const KINDS: readonly Kind[] = [
  { round: true, aspect: 1 },
  { round: false, aspect: 1 },
  { round: false, aspect: 4 / 3 },
  { round: false, aspect: 16 / 9 },
];

interface Place {
  marginX: number;
  marginY: number;
  /** Height in pixels. */
  size: number;
}

interface Candidate extends Place {
  kind: Kind;
  corner: Corner;
  score: number;
}

type Point = readonly [x: number, y: number];

/** One point on each side, `along` (0 to 1) it. */
const sidePoints = (kind: Kind, along: number): Point[] => [
  [along * kind.aspect, 0],
  [0, along],
  [along * kind.aspect, 1],
  [kind.aspect, along],
];

/** Points on the outline for a height of 1, from the top left corner. */
const outlineOf = (kind: Kind): Point[] => {
  if (kind.round) {
    return Array.from({ length: 48 }, (_, index) => {
      // 17 and 48 share no factor, so the first few points already go round.
      const turn = (((index * 17) % 48) / 48) * Math.PI * 2;
      return [0.5 + Math.cos(turn) / 2, 0.5 + Math.sin(turn) / 2] as const;
    });
  }
  return Array.from(
    { length: 12 },
    (_, index) => 0.2 + (index * 0.6) / 11
  ).flatMap((along) => sidePoints(kind, along));
};

/** Points close to the corners, which a rounded picture does not touch. */
const cornerPoints = (kind: Kind): Point[] => {
  const near = 0.055;
  return [near, 1 - near].flatMap((along) => sidePoints(kind, along));
};

/** The largest value within `reach` pixels, both ways. */
const widen = (
  values: Float32Array,
  width: number,
  height: number,
  reach: number
): Float32Array => {
  const pass = (source: Float32Array, step: number, along: number) => {
    const target = new Float32Array(source.length);
    for (let index = 0; index < source.length; index += 1) {
      const at = step === 1 ? index % width : Math.floor(index / width);
      let largest = 0;
      for (let shift = -reach; shift <= reach; shift += 1) {
        if (at + shift >= 0 && at + shift < along) {
          largest = Math.max(largest, source[index + shift * step]);
        }
      }
      target[index] = largest;
    }
    return target;
  };
  return pass(pass(values, 1, width), width, height);
};

const cornerOf = (
  map: StillMap,
  kind: Kind,
  corner: Corner,
  place: Place
): { left: number; top: number } => ({
  left: corner.endsWith("left")
    ? place.marginX
    : map.width - place.marginX - place.size * kind.aspect,
  top: corner.startsWith("top")
    ? place.marginY
    : map.height - place.marginY - place.size,
});

/** Average edge along points scaled to `size`; gives up early when weak. */
const scorePoints = (
  map: StillMap,
  edges: Float32Array,
  points: readonly Point[],
  left: number,
  top: number,
  size: number
): number => {
  let sum = 0;
  for (const [index, [x, y]] of points.entries()) {
    const column = Math.floor(left + x * size);
    const row = Math.floor(top + y * size);
    if (column >= 0 && row >= 0 && column < map.width && row < map.height) {
      sum += edges[row * map.width + column];
    }
    if (index === 15 && sum < 16 * 0.35) {
      return 0;
    }
  }
  return sum / points.length;
};

/** The best rough places of one shape in one corner. */
const searchCorner = (
  map: StillMap,
  edges: Float32Array,
  kind: Kind,
  corner: Corner
): Candidate[] => {
  const short = Math.min(map.width, map.height);
  const points = outlineOf(kind);
  const margin = short * MOST_MARGIN;
  const found: Candidate[] = [];
  for (
    let size = Math.floor(short * SMALLEST);
    size <= short * LARGEST;
    size += COARSE_STEP
  ) {
    let best: Candidate | null = null;
    for (let marginX = 2; marginX <= margin; marginX += COARSE_STEP) {
      for (let marginY = 2; marginY <= margin; marginY += COARSE_STEP) {
        const place = { marginX, marginY, size };
        const { left, top } = cornerOf(map, kind, corner, place);
        const score = scorePoints(map, edges, points, left, top, size);
        if (score >= COARSE_SCORE && score > (best?.score ?? 0)) {
          best = { ...place, kind, corner, score };
        }
      }
    }
    if (best) {
      found.push(best);
    }
  }
  return found.sort((a, b) => b.score - a.score).slice(0, 4);
};

/** The exact place close to a rough one, equal ones averaged. */
const refine = (
  map: StillMap,
  edges: Float32Array,
  rough: Candidate
): Candidate => {
  const points = outlineOf(rough.kind);
  const tried: Candidate[] = [];
  for (let size = rough.size - 4; size <= rough.size + 4; size += 1) {
    for (let x = -4; x <= 4; x += 1) {
      for (let y = -4; y <= 4; y += 1) {
        const place = {
          marginX: rough.marginX + x,
          marginY: rough.marginY + y,
          size,
        };
        const { left, top } = cornerOf(map, rough.kind, rough.corner, place);
        const score = scorePoints(map, edges, points, left, top, size);
        tried.push({ ...rough, ...place, score });
      }
    }
  }
  const best = Math.max(...tried.map((entry) => entry.score));
  const equal = tried.filter((entry) => entry.score >= best - 0.01);
  return {
    ...rough,
    marginX: mean(equal.map((entry) => entry.marginX)),
    marginY: mean(equal.map((entry) => entry.marginY)),
    size: mean(equal.map((entry) => entry.size)),
    score: best,
  };
};

/** Edges along the same shape a little smaller, around the same middle. */
const insideScore = (
  map: StillMap,
  edges: Float32Array,
  found: Candidate
): number => {
  const { left, top } = cornerOf(map, found.kind, found.corner, found);
  const scale = 0.82;
  const inset = (found.size * (1 - scale)) / 2;
  return scorePoints(
    map,
    edges,
    outlineOf(found.kind),
    left + inset * found.kind.aspect,
    top + inset,
    found.size * scale
  );
};

const averageChange = (
  a: Pixels,
  b: Pixels,
  left: number,
  top: number,
  right: number,
  bottom: number
): number => {
  let sum = 0;
  let count = 0;
  for (let y = Math.max(0, Math.round(top)); y < bottom; y += 2) {
    for (let x = Math.max(0, Math.round(left)); x < right; x += 2) {
      const at = (y * a.width + x) * 4;
      sum += Math.abs(
        lumaOf(a.data[at], a.data[at + 1], a.data[at + 2]) -
          lumaOf(b.data[at], b.data[at + 1], b.data[at + 2])
      );
      count += 1;
    }
  }
  return count === 0 ? 0 : sum / count;
};

/** Share of the stills in which the inside moved since the one before. */
const movesInside = (map: StillMap, found: Candidate): number => {
  const { left, top } = cornerOf(map, found.kind, found.corner, found);
  const width = found.size * found.kind.aspect;
  const moved = map.frames
    .slice(1)
    .filter(
      (frame, index) =>
        averageChange(
          map.frames[index],
          frame,
          left + width * 0.2,
          top + found.size * 0.2,
          left + width * 0.8,
          top + found.size * 0.8
        ) > 2.5
    );
  return moved.length / (map.frames.length - 1);
};

const shapeOf = (
  map: StillMap,
  edges: Float32Array,
  found: Candidate
): CameraPicture["value"]["shape"] => {
  if (found.kind.round) {
    return "circle";
  }
  const { left, top } = cornerOf(map, found.kind, found.corner, found);
  const points = cornerPoints(found.kind);
  return scorePoints(map, edges, points, left, top, found.size) >= 0.5
    ? "square"
    : "rounded";
};

/** Null when no corner has one. */
export const findCamera = (map: StillMap): CameraPicture | null => {
  if (map.frames.length < MIN_STILLS) {
    return null;
  }
  const rough = widen(map.edge, map.width, map.height, 3);
  const fine = widen(map.edge, map.width, map.height, 1);
  let best: Candidate | null = null;
  for (const kind of KINDS) {
    for (const corner of CORNERS) {
      for (const candidate of searchCorner(map, rough, kind, corner)) {
        const found = refine(map, fine, candidate);
        const isGood =
          found.score >= (kind.round ? CIRCLE_SCORE : BOX_SCORE) &&
          found.score - insideScore(map, fine, found) >= ABOVE_INSIDE &&
          movesInside(map, found) >= 0.6;
        if (isGood && found.score > (best?.score ?? 0) + 0.02) {
          best = found;
        }
      }
    }
  }
  if (!best) {
    return null;
  }
  const short = Math.min(map.width, map.height);
  // A wide camera picture counts as the square with the same area.
  const size = (best.size * Math.sqrt(best.kind.aspect)) / short;
  return {
    value: {
      shape: shapeOf(map, fine, best),
      size: Math.min(LARGEST, Math.max(SMALLEST, size)),
      corner: best.corner,
    },
    confidence: Math.min(0.9, 0.45 + 0.5 * best.score),
  };
};
