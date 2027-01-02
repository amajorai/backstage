// The zooms of a video: how many a minute, how much closer, and whether they
// are quick punches or slow pushes. Only zooms inside one shot count. A jump
// to a closer picture is a cut, and the pace has those.
//
// The stills are half a second or more apart, with a few runs of 125 ms, so
// short zooms are seen in part of the video only. The confidence says so.
// The comparing is in `picture-scale.ts`. Pure.

import type { Cut } from "@/studio/references/measure/cuts";
import { momentsAt } from "@/studio/references/measure/moments";
import { mean, median, roundTo } from "@/studio/references/measure/numbers";
import {
  compareScale,
  type GreyStill,
  type ScaleChange,
} from "@/studio/references/measure/picture-scale";
import type { Measured, ZoomFinding } from "@/studio/references/types";

export interface TimedStill {
  atMs: number;
  still: GreyStill;
}

const MINUTE_MS = 60_000;
/** Between stills further apart than this, anything can have happened. */
const LONGEST_GAP_MS = 1500;
/** A cut this close to a still may be before or after it. */
const CUT_MARGIN_MS = 40;
const DISSOLVE_MARGIN_MS = 600;
/** A zoom shorter than this is a punch, a longer one a push. */
const SLOW_MS = 1500;
/** Slower than this (logarithm a second) is left to the slow look. */
const LOWEST_SPEED = 0.08;
const SMALLEST_QUICK = Math.log(1.05);
const SMALLEST_SLOW = Math.log(1.04);
/** A slow push is looked for in pieces of a shot this long. */
const SLOW_WINDOW_MS = 6000;
/** In the middle of a steady push, this much of it is done. */
const HALFWAY = { from: 0.2, to: 0.8 };
/** With less than this to look at, nothing is said. */
const LEAST_WATCHED_MS = 10_000;

interface ZoomSeen {
  fromMs: number;
  toMs: number;
  durationMs: number;
  /** Above 0 is closer, below is back out. */
  logSize: number;
  /** The stills before and after it stand still, so all of it was seen. */
  whole: boolean;
  /** It fell between two stills far apart: its speed is an estimate. */
  coarse: boolean;
}

interface Pair {
  before: TimedStill;
  after: TimedStill;
  change: ScaleChange;
}

const crossesCut = (cuts: readonly Cut[], from: number, to: number): boolean =>
  cuts.some(({ atMs, gradual }) => {
    const margin = gradual ? DISSOLVE_MARGIN_MS : CUT_MARGIN_MS;
    return atMs > from - margin && atMs <= to + margin;
  });

/** The stills of each shot, in order. */
export const shotsOf = (
  stills: readonly TimedStill[],
  cuts: readonly Cut[]
): TimedStill[][] => {
  const shots: TimedStill[][] = [];
  let shot: TimedStill[] = [];
  for (const still of [...stills].sort((a, b) => a.atMs - b.atMs)) {
    const last = shot.at(-1);
    if (last && crossesCut(cuts, last.atMs, still.atMs)) {
      shots.push(shot);
      shot = [];
    }
    shot.push(still);
  }
  return shot.length > 0 ? [...shots, shot] : shots;
};

const gapOf = ({ before, after }: Pair): number => after.atMs - before.atMs;

const isMoving = (pair: Pair, sign: number): boolean =>
  pair.change.kind === "zoom" &&
  Math.sign(pair.change.logSize) === sign &&
  Math.abs(pair.change.logSize) / (gapOf(pair) / 1000) >= LOWEST_SPEED;

const sizeOf = ({ change }: Pair): number =>
  change.kind === "zoom" ? change.logSize : 0;

/** The last one; only for lists that are never empty. */
const lastOf = <T>(items: readonly T[]): T => items.at(-1) ?? items[0];

/** Pairs in a row that zoom the same way are one zoom. */
const quickZooms = (pairs: readonly Pair[]): ZoomSeen[] => {
  const zooms: ZoomSeen[] = [];
  let at = 0;
  while (at < pairs.length) {
    const sign = Math.sign(sizeOf(pairs[at]));
    if (sign === 0 || !isMoving(pairs[at], sign)) {
      at += 1;
      continue;
    }
    let end = at + 1;
    while (end < pairs.length && isMoving(pairs[end], sign)) {
      end += 1;
    }
    const run = pairs.slice(at, end);
    const logSize = run.reduce((sum, pair) => sum + sizeOf(pair), 0);
    if (Math.abs(logSize) >= SMALLEST_QUICK) {
      const gap = mean(run.map(gapOf));
      const fromMs = run[0].before.atMs;
      const toMs = lastOf(run).after.atMs;
      zooms.push({
        fromMs,
        toMs,
        // It starts and ends somewhere between two stills.
        durationMs: Math.max(gap / 2, toMs - fromMs - gap),
        logSize,
        whole:
          pairs[at - 1]?.change.kind === "still" &&
          pairs[end]?.change.kind === "still",
        coarse: run.length === 1,
      });
    }
    at = end;
  }
  return zooms;
};

const overlaps = (
  zooms: readonly ZoomSeen[],
  fromMs: number,
  toMs: number
): boolean => zooms.some((zoom) => zoom.fromMs < toMs && zoom.toMs > fromMs);

/** The stills of a shot in pieces of at most `SLOW_WINDOW_MS`, ends shared. */
const piecesOf = (shot: readonly TimedStill[]): TimedStill[][] => {
  const pieces: TimedStill[][] = [];
  let from = 0;
  for (let at = 1; at < shot.length; at += 1) {
    const isLast = at === shot.length - 1;
    if (isLast || shot[at + 1].atMs - shot[from].atMs > SLOW_WINDOW_MS) {
      pieces.push(shot.slice(from, at + 1));
      from = at;
    }
  }
  return pieces.filter(
    (piece) => piece.length > 2 && lastOf(piece).atMs - piece[0].atMs >= SLOW_MS
  );
};

const midStill = (piece: readonly TimedStill[]): TimedStill => {
  const middle = (piece[0].atMs + lastOf(piece).atMs) / 2;
  return piece
    .slice(1, -1)
    .reduce((best, next) =>
      Math.abs(next.atMs - middle) < Math.abs(best.atMs - middle) ? next : best
    );
};

/** A push is steady: halfway in time, it is about halfway in size. */
const slowZoom = (piece: readonly TimedStill[]): ZoomSeen | null => {
  const first = piece[0];
  const last = lastOf(piece);
  const all = compareScale(first.still, last.still);
  if (all.kind !== "zoom" || Math.abs(all.logSize) < SMALLEST_SLOW) {
    return null;
  }
  const middle = midStill(piece);
  const half = compareScale(first.still, middle.still);
  const done = half.kind === "zoom" ? half.logSize / all.logSize : 0;
  return done >= HALFWAY.from && done <= HALFWAY.to
    ? {
        fromMs: first.atMs,
        toMs: last.atMs,
        durationMs: last.atMs - first.atMs,
        logSize: all.logSize,
        whole: true,
        coarse: false,
      }
    : null;
};

/** Pieces that follow each other and push the same way are one push. */
const joinPushes = (zooms: readonly ZoomSeen[]): ZoomSeen[] => {
  const joined: ZoomSeen[] = [];
  for (const zoom of zooms) {
    const last = joined.at(-1);
    if (
      last &&
      last.toMs === zoom.fromMs &&
      Math.sign(last.logSize) === Math.sign(zoom.logSize)
    ) {
      joined[joined.length - 1] = {
        ...last,
        toMs: zoom.toMs,
        durationMs: last.durationMs + zoom.durationMs,
        logSize: last.logSize + zoom.logSize,
      };
    } else {
      joined.push(zoom);
    }
  }
  return joined;
};

interface ShotZooms {
  zooms: ZoomSeen[];
  watchedMs: number;
  /** Pairs of stills that changed in a way nobody can name. */
  unclear: number;
  compared: number;
}

const watchShot = async (
  shot: readonly TimedStill[],
  breathe: () => Promise<void>
): Promise<ShotZooms> => {
  const quick: ZoomSeen[] = [];
  const counts = { watchedMs: 0, unclear: 0, compared: 0 };
  let pairs: Pair[] = [];
  const endRun = () => {
    quick.push(...quickZooms(pairs));
    pairs = [];
  };
  for (const [index, after] of shot.entries()) {
    const before = shot[index - 1];
    const gap = before ? after.atMs - before.atMs : 0;
    if (gap > LONGEST_GAP_MS) {
      endRun();
    }
    if (!before || gap <= 0 || gap > LONGEST_GAP_MS) {
      continue;
    }
    const change = compareScale(before.still, after.still);
    pairs.push({ before, after, change });
    counts.watchedMs += gap;
    counts.compared += 1;
    counts.unclear += change.kind === "unclear" ? 1 : 0;
    await breathe();
  }
  endRun();

  const slow: ZoomSeen[] = [];
  for (const piece of piecesOf(shot)) {
    const from = piece[0].atMs;
    const to = lastOf(piece).atMs;
    if (overlaps(quick, from, to)) {
      continue;
    }
    const zoom = slowZoom(piece);
    if (zoom) {
      slow.push(zoom);
    }
    // Stills too far apart for a quick zoom still show a slow one.
    for (let at = 1; at < piece.length; at += 1) {
      const gap = piece[at].atMs - piece[at - 1].atMs;
      counts.watchedMs += gap > LONGEST_GAP_MS ? gap : 0;
    }
    await breathe();
  }
  return { ...counts, zooms: [...quick, ...joinPushes(slow)] };
};

const kindOf = ({ durationMs }: ZoomSeen): ZoomFinding["kind"] =>
  durationMs >= SLOW_MS ? "slow" : "quick";

/** Going in and coming back out is one zoom; a push has no way back. */
const countZooms = (zooms: readonly ZoomSeen[]): number => {
  const quick = zooms.filter((zoom) => kindOf(zoom) === "quick");
  const closer = quick.filter(({ logSize }) => logSize > 0).length;
  return zooms.length - quick.length + Math.max(closer, quick.length - closer);
};

/** One zoom is hardly a habit, and much of the video may not have been seen. */
const surenessOf = (
  zooms: readonly ZoomSeen[],
  counted: number,
  watchedShare: number,
  unclearShare: number
): number => {
  const many = Math.min(0.85, 0.25 + 0.12 * counted);
  const seen = 0.6 + 0.4 * Math.min(1, watchedShare / 0.5);
  const clear = 1 - 0.5 * unclearShare;
  const exact = zooms.every(({ coarse }) => coarse) ? 0.9 : 1;
  const whole = zooms.some((zoom) => zoom.whole) ? 1 : 0.8;
  return many * seen * clear * exact * whole;
};

/** Null when there is too little to look at, or no zoom was seen. */
export const measureZooms = async (
  stills: readonly TimedStill[],
  cuts: readonly Cut[],
  durationMs: number,
  breathe: () => Promise<void>
): Promise<Measured<ZoomFinding> | null> => {
  const shots: ShotZooms[] = [];
  for (const shot of shotsOf(stills, cuts)) {
    shots.push(await watchShot(shot, breathe));
  }
  const total = (read: (shot: ShotZooms) => number): number =>
    shots.reduce((sum, shot) => sum + read(shot), 0);
  const watchedMs = total((shot) => shot.watchedMs);
  const zooms = shots.flatMap((shot) => shot.zooms);
  const enough = watchedMs >= Math.min(LEAST_WATCHED_MS, durationMs / 2);
  if (zooms.length === 0 || !enough) {
    return null;
  }
  const slow = zooms.filter((zoom) => kindOf(zoom) === "slow");
  const kind = slow.length * 2 > zooms.length ? "slow" : "quick";
  const same = zooms.filter((zoom) => kindOf(zoom) === kind);
  const whole = same.filter((zoom) => zoom.whole);
  const counted = countZooms(zooms);
  return {
    value: {
      zoomsPerMinute: roundTo((counted * MINUTE_MS) / watchedMs, 1),
      kind,
      strength: roundTo(
        Math.exp(
          median(
            (whole.length > 0 ? whole : same).map(({ logSize }) =>
              Math.abs(logSize)
            )
          )
        ),
        2
      ),
      durationMs: Math.round(median(same.map((zoom) => zoom.durationMs))),
    },
    confidence: roundTo(
      surenessOf(
        zooms,
        counted,
        watchedMs / Math.max(1, durationMs),
        total((shot) => shot.unclear) /
          Math.max(
            1,
            total((shot) => shot.compared)
          )
      ),
      2
    ),
    // Only the times: which still is near is known where all of them are.
    moments: momentsAt(
      [],
      same.map(({ fromMs, toMs }) => (fromMs + toMs) / 2)
    ),
  };
};
