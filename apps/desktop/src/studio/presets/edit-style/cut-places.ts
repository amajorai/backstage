// Where new cuts go: how many each free stretch of the video gets, and the
// exact places, snapped to the ends of sentences, pauses and words. Numbers
// only (output milliseconds), so it knows nothing about clips. Pure.

/** A stretch without a cut in it, where new cuts may go. */
export interface Stretch {
  start: number;
  end: number;
  /**
   * New cuts here must come in pairs: what follows starts from the wide
   * shot without a cut of its own (a zoom the user placed).
   */
  pairs: boolean;
}

/** A good place for a cut. `weight` 0 (fine) to 1 (the end of a sentence). */
export interface CutPlace {
  atMs: number;
  weight: number;
}

/** No shot gets shorter than this. */
export const MIN_SHOT_MS = 600;

/** How far from its even place a cut may move, as a share of the spacing. */
const REACH = 0.45;
/** A place of weight 1 wins over one this share of the spacing nearer by. */
const WEIGHT_PULL = 0.3;

/**
 * How many of `count` cuts each stretch gets: always the one whose shots
 * would be longest, until all are given or every shot is at its shortest.
 */
export const shareCuts = (
  stretches: readonly Stretch[],
  count: number
): number[] => {
  const given = stretches.map(() => 0);
  let left = Math.max(0, count);
  while (left > 0) {
    let best = -1;
    let bestShot = 0;
    for (const [index, { start, end, pairs }] of stretches.entries()) {
      const step = pairs ? 2 : 1;
      const length = end - start;
      const after = length / (given[index] + step + 1);
      const shot = length / (given[index] + 1);
      if (step <= left && after >= MIN_SHOT_MS && shot > bestShot) {
        best = index;
        bestShot = shot;
      }
    }
    if (best < 0) {
      break;
    }
    const step = stretches[best].pairs ? 2 : 1;
    given[best] += step;
    left -= step;
  }
  return given;
};

/** The best of the sorted `places` near `ideal`, or `ideal` itself. */
const snap = (
  places: readonly CutPlace[],
  ideal: number,
  spacing: number,
  from: number,
  to: number
): number => {
  const low = Math.max(from, ideal - spacing * REACH);
  const high = Math.min(to, ideal + spacing * REACH);
  let best = Math.min(high, Math.max(low, ideal));
  let bestCost = Number.POSITIVE_INFINITY;
  for (const place of places) {
    if (place.atMs < low || place.atMs > high) {
      continue;
    }
    const cost =
      Math.abs(place.atMs - ideal) - place.weight * spacing * WEIGHT_PULL;
    if (cost < bestCost) {
      best = place.atMs;
      bestCost = cost;
    }
  }
  return best;
};

/** `count` cut times inside a stretch, spread evenly and then snapped. */
export const placeCuts = (
  stretch: Stretch,
  count: number,
  places: readonly CutPlace[]
): number[] => {
  const spacing = (stretch.end - stretch.start) / (count + 1);
  const cuts: number[] = [];
  let previous = stretch.start;
  for (let index = 1; index <= count; index++) {
    const room = (count - index + 1) * MIN_SHOT_MS;
    const at = Math.round(
      snap(
        places,
        stretch.start + index * spacing,
        spacing,
        previous + MIN_SHOT_MS,
        stretch.end - room
      )
    );
    cuts.push(at);
    previous = at;
  }
  return cuts;
};
