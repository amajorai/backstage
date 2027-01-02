// Where one shot ends and the next begins, from ffmpeg's scene scores and
// checked against the stills around each place.
//
// - A cut stands out from its own half second: fast action scores high all
//   the time, so the same score means less there.
// - Peaks a few frames apart are one event. A flash goes up and comes back;
//   when the picture is the same after it, it is no cut at all.
// - On a screen recording a window that opens scores like a cut, but the
//   rest of the screen stays exactly the same. That is no cut either.
// - A dissolve has no peak. It shows in the stills: steady, then other
//   colours, then steady again.
//
// Pure.

import type { RawReference, SceneScore } from "@/studio/lib/native-reference";
import {
  comparePrints,
  type FramePrint,
} from "@/studio/references/measure/frame-print";
import { median } from "@/studio/references/measure/numbers";

export interface Cut {
  atMs: number;
  /** A dissolve or another slow change. */
  gradual: boolean;
}

export interface CutList {
  cuts: Cut[];
  /** How many of them (and of the places left out) could be otherwise. */
  doubtful: number;
}

export interface TimedPrint {
  atMs: number;
  /** As `FrameSample.burst`. */
  burst: number;
  print: FramePrint;
}

const LOWEST_SCORE = 0.1;
/** Enough on its own, without stills to check it. */
const CLEAR_SCORE = 0.2;
const TIMES_AROUND = 3;
const ABOVE_AROUND = 0.04;
/** Peaks closer than this are one event (a flash, a shake). */
const ONE_EVENT_MS = 220;
const CROWD_MS = 120;
const MOST_IN_CROWD = 2;
/** A change this close to the start or the end is a fade, not a cut. */
const EDGE_MS = 150;
const CHECK_MARGIN_MS = 60;
const CHECK_REACH_MS = 2500;
/** Same share between neighbours from which it is a screen recording. */
const SCREEN_SAME = 0.85;
const SCREEN_LOOK_MS = 12_000;
const MAX_SPREAD_MS = 2500;

interface SceneEvent {
  startMs: number;
  endMs: number;
  atMs: number;
  score: number;
  peaks: number;
}

type Verdict = "cut" | "doubtful" | "no";

/** How many frames right next to `index` changed about as much. */
const crowdAround = (scenes: readonly SceneScore[], index: number): number => {
  const { atMs, score } = scenes[index];
  let count = 0;
  for (const step of [-1, 1]) {
    let at = index + step;
    while (
      at >= 0 &&
      at < scenes.length &&
      Math.abs(scenes[at].atMs - atMs) <= CROWD_MS
    ) {
      count += scenes[at].score >= score * 0.5 ? 1 : 0;
      at += step;
    }
  }
  return count;
};

const findEvents = (
  scenes: readonly SceneScore[],
  durationMs: number
): SceneEvent[] => {
  const events: SceneEvent[] = [];
  for (const [index, scene] of scenes.entries()) {
    const standsOut =
      scene.score >= LOWEST_SCORE &&
      scene.score >= scene.around * TIMES_AROUND + ABOVE_AROUND &&
      scene.atMs >= EDGE_MS &&
      scene.atMs <= durationMs - EDGE_MS &&
      crowdAround(scenes, index) <= MOST_IN_CROWD;
    if (!standsOut) {
      continue;
    }
    const last = events.at(-1);
    if (last && scene.atMs - last.endMs < ONE_EVENT_MS) {
      last.endMs = scene.atMs;
      last.score = Math.max(last.score, scene.score);
      last.peaks += 1;
    } else {
      events.push({
        startMs: scene.atMs,
        endMs: scene.atMs,
        atMs: scene.atMs,
        score: scene.score,
        peaks: 1,
      });
    }
  }
  return events;
};

/** Same share of each pair of neighbouring stills between two times. */
const stillnessBetween = (
  prints: readonly TimedPrint[],
  fromMs: number,
  toMs: number
): number | null => {
  const shares: number[] = [];
  for (const [index, next] of prints.entries()) {
    const before = prints[index - 1];
    if (before && before.atMs >= fromMs && next.atMs <= toMs) {
      shares.push(comparePrints(before.print, next.print).sameShare);
    }
  }
  return shares.length < 2 ? null : median(shares);
};

/**
 * Whether the video looks like a screen recording on both sides of a place.
 * Where there are too few stills close by, the whole video decides.
 */
type ScreenCheck = (startMs: number, endMs: number) => boolean;

const createScreenCheck = (spread: readonly TimedPrint[]): ScreenCheck => {
  const overall =
    stillnessBetween(
      spread,
      Number.NEGATIVE_INFINITY,
      Number.POSITIVE_INFINITY
    ) ?? 0;
  return (startMs, endMs) => {
    const before =
      stillnessBetween(spread, startMs - SCREEN_LOOK_MS, startMs) ?? overall;
    const after =
      stillnessBetween(spread, endMs, endMs + SCREEN_LOOK_MS) ?? overall;
    return Math.min(before, after) >= SCREEN_SAME;
  };
};

const judge = (
  event: SceneEvent,
  previousMs: number,
  nextMs: number,
  prints: readonly TimedPrint[],
  isScreen: ScreenCheck
): Verdict => {
  const before = prints
    .filter((print) => print.atMs < event.startMs - CHECK_MARGIN_MS)
    .at(-1);
  const after = prints.find(
    (print) => print.atMs > event.endMs + CHECK_MARGIN_MS
  );
  const canCheck =
    before &&
    after &&
    before.atMs > previousMs &&
    after.atMs < nextMs &&
    event.startMs - before.atMs <= CHECK_REACH_MS &&
    after.atMs - event.endMs <= CHECK_REACH_MS;
  const onScreen = isScreen(event.startMs, event.endMs);
  if (!canCheck) {
    if (onScreen) {
      return "no";
    }
    return event.score >= CLEAR_SCORE ? "cut" : "doubtful";
  }
  const change = comparePrints(before.print, after.print);
  if (event.peaks > 1 && change.difference < 12 && change.histogram < 0.3) {
    return "no";
  }
  if (onScreen) {
    // Another window in front still leaves the menu bar or the clock.
    return change.sameShare >= 0.04 || event.score < CLEAR_SCORE
      ? "no"
      : "doubtful";
  }
  if (change.sameShare >= 0.9) {
    return "no";
  }
  const clear =
    event.score >= CLEAR_SCORE ||
    change.histogram >= 0.35 ||
    (change.sameShare < 0.5 && change.difference >= 12);
  return clear ? "cut" : "doubtful";
};

/** Dissolves and other changes too slow for a peak, from the spread stills. */
const findGradual = (
  spread: readonly TimedPrint[],
  events: readonly SceneEvent[],
  isScreen: ScreenCheck
): number[] => {
  const found: number[] = [];
  const isSteady = (from: number, to: number) => {
    const { difference, histogram } = comparePrints(
      spread[from].print,
      spread[to].print
    );
    return difference <= 14 && histogram <= 0.3;
  };
  const isOther = (from: number, to: number) => {
    const { difference, histogram } = comparePrints(
      spread[from].print,
      spread[to].print
    );
    return difference >= 20 && histogram >= 0.5;
  };
  const hasEvent = (fromMs: number, toMs: number) =>
    events.some((event) => event.startMs > fromMs && event.startMs < toMs);

  let index = 1;
  while (index < spread.length - 2) {
    const from = index;
    const to = [from + 1, from + 2].find(
      (end) =>
        end + 1 < spread.length &&
        spread[end].atMs - spread[from].atMs <= MAX_SPREAD_MS * 2 &&
        !hasEvent(spread[from - 1].atMs, spread[end + 1].atMs) &&
        isOther(from, end) &&
        isSteady(from - 1, from) &&
        isSteady(end, end + 1)
    );
    if (to !== undefined) {
      if (!isScreen(spread[from].atMs, spread[to].atMs)) {
        found.push((spread[from].atMs + spread[to].atMs) / 2);
      }
      index = to;
    }
    index += 1;
  }
  return found;
};

/** Every cut of the video, in order. */
export const findCuts = (
  raw: Pick<RawReference, "scenes" | "durationMs">,
  prints: readonly TimedPrint[]
): CutList => {
  const ordered = [...prints].sort((a, b) => a.atMs - b.atMs);
  const spread = ordered.filter((print) => print.burst === 0);
  const events = findEvents(raw.scenes, raw.durationMs);
  const isScreen = createScreenCheck(spread);
  const cuts: Cut[] = [];
  let doubtful = 0;
  for (const [index, event] of events.entries()) {
    const verdict = judge(
      event,
      events[index - 1]?.endMs ?? Number.NEGATIVE_INFINITY,
      events[index + 1]?.startMs ?? Number.POSITIVE_INFINITY,
      ordered,
      isScreen
    );
    if (verdict === "doubtful") {
      doubtful += 1;
    }
    if (verdict !== "no") {
      cuts.push({ atMs: event.atMs, gradual: false });
    }
  }
  const spacing = median(
    spread.slice(1).map((print, index) => print.atMs - spread[index].atMs)
  );
  if (spread.length >= 4 && spacing <= MAX_SPREAD_MS) {
    for (const atMs of findGradual(spread, events, isScreen)) {
      cuts.push({ atMs, gradual: true });
      doubtful += 1;
    }
  }
  return { cuts: cuts.sort((a, b) => a.atMs - b.atMs), doubtful };
};
