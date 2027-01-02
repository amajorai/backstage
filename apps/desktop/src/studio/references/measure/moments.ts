// The places in a video a finding comes from: at most five, each with the
// still that shows it. Pure.

import type { FrameSample } from "@/studio/lib/native-reference";
import { spreadOver } from "@/studio/references/measure/numbers";
import type { Moment } from "@/studio/references/types";

const MAX_MOMENTS = 5;

/** The still closest in time, or undefined when there are none. */
export const nearestFrame = (
  frames: readonly FrameSample[],
  atMs: number
): FrameSample | undefined => {
  let best: FrameSample | undefined;
  for (const frame of frames) {
    if (!best || Math.abs(frame.atMs - atMs) < Math.abs(best.atMs - atMs)) {
      best = frame;
    }
  }
  return best;
};

/** Moments at `times`, spread over them, each with the closest still. */
export const momentsAt = (
  frames: readonly FrameSample[],
  times: readonly number[]
): Moment[] => {
  const ordered = [...new Set(times.map((time) => Math.round(time)))].sort(
    (a, b) => a - b
  );
  return spreadOver(ordered, MAX_MOMENTS).map((atMs) => {
    const frame = nearestFrame(frames, atMs);
    return frame ? { atMs, frame: frame.name } : { atMs };
  });
};

/** Moments for something the whole video has, away from its very ends. */
export const momentsOverall = (frames: readonly FrameSample[]): Moment[] =>
  momentsAt(
    frames,
    frames.length === 0
      ? []
      : [0.15, 0.5, 0.85].map(
          (share) => frames[Math.round((frames.length - 1) * share)].atMs
        )
  );
