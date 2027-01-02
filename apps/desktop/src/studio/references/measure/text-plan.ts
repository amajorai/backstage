// Which stills the text finder reads. It takes about a fifth of a second a
// still, so a first round over the whole video finds where the words are,
// and only when there are captions a second round reads a few runs of stills
// to see how the words come in. Pure.

import type { FrameSample } from "@/studio/lib/native-reference";
import { spreadOver } from "@/studio/references/measure/numbers";
import { HOOK_MS } from "@/studio/references/types";

/** Stills over the whole video in the first round. */
export const SPREAD_READS = 40;
const HOOK_READS = 5;
/** Runs in the second round, and stills in each: 88 reads at the most. */
export const BURST_READS = 4;
export const STILLS_PER_BURST = 12;
/** With fewer stills over the whole video, those of the runs help out. */
const FEW_STILLS = 12;
const LEAST_APART_MS = 400;

const inOrder = (frames: readonly FrameSample[]): FrameSample[] =>
  [...frames].sort((a, b) => a.atMs - b.atMs);

/** The stills spread over the video; a short one has to use its runs too. */
export const spreadStills = (frames: readonly FrameSample[]): FrameSample[] => {
  const spread = frames.filter((frame) => frame.burst === 0);
  if (spread.length >= FEW_STILLS) {
    return inOrder(spread);
  }
  const chosen = [...spread];
  for (const frame of inOrder(frames)) {
    const isClose = chosen.some(
      (other) => Math.abs(other.atMs - frame.atMs) < LEAST_APART_MS
    );
    if (!isClose) {
      chosen.push(frame);
    }
  }
  return inOrder(chosen);
};

/** The first round: a few stills of the opening, the others evenly. */
export const planFirstReads = (
  frames: readonly FrameSample[]
): FrameSample[] => {
  const spread = spreadStills(frames);
  if (spread.length <= SPREAD_READS) {
    return spread;
  }
  const opening = spread.filter((frame) => frame.atMs < HOOK_MS);
  const chosen = new Set(spreadOver(opening, HOOK_READS));
  const others = spread.filter((frame) => !chosen.has(frame));
  return inOrder([
    ...chosen,
    ...spreadOver(others, SPREAD_READS - chosen.size),
  ]);
};

/** The second round: the runs closest to where captions were seen. */
export const planBurstReads = (
  frames: readonly FrameSample[],
  captionTimes: readonly number[]
): FrameSample[][] => {
  const runs = new Map<number, FrameSample[]>();
  for (const frame of inOrder(frames)) {
    if (frame.burst > 0) {
      runs.set(frame.burst, [...(runs.get(frame.burst) ?? []), frame]);
    }
  }
  const distance = (run: readonly FrameSample[]) => {
    const middle = run[Math.floor(run.length / 2)].atMs;
    return Math.min(...captionTimes.map((time) => Math.abs(time - middle)));
  };
  return [...runs.values()]
    .filter((run) => run.length >= 3)
    .sort((a, b) => distance(a) - distance(b))
    .slice(0, BURST_READS)
    .map((run) => run.slice(0, STILLS_PER_BURST));
};
