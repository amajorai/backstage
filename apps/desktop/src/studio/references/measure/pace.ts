// How fast a video is cut: numbers from its cuts and its pauses. Pure.

import type { RawReference } from "@/studio/lib/native-reference";
import type { CutList } from "@/studio/references/measure/cuts";
import { momentsAt } from "@/studio/references/measure/moments";
import { mean, median, roundTo } from "@/studio/references/measure/numbers";
import {
  HOOK_MS,
  type Measured,
  type PaceNumbers,
} from "@/studio/references/types";

/** `RawReference.scenes` stops here; a longer video misses its later cuts. */
const MOST_SCENES = 20_000;
/** A pause this close to the start or the end is not between words. */
const EDGE_MS = 100;

const silenceNumbers = (
  raw: RawReference
): Pick<PaceNumbers, "longestSilenceMs" | "silenceShare"> => {
  if (!raw.hasAudio) {
    return { longestSilenceMs: null, silenceShare: null };
  }
  const lengths = raw.silences.map(({ startMs, endMs }) =>
    Math.max(0, endMs - startMs)
  );
  const between = raw.silences.filter(
    ({ startMs, endMs }) =>
      startMs > EDGE_MS && endMs < raw.durationMs - EDGE_MS
  );
  return {
    longestSilenceMs: Math.round(
      Math.max(0, ...between.map(({ startMs, endMs }) => endMs - startMs))
    ),
    silenceShare: roundTo(
      Math.min(
        1,
        lengths.reduce((sum, length) => sum + length, 0) / raw.durationMs
      ),
      3
    ),
  };
};

const confidenceOf = (raw: RawReference, list: CutList): number => {
  const sure = 0.95 - 0.4 * (list.doubtful / Math.max(1, list.cuts.length));
  const checked = raw.frames.length >= 4 ? sure : Math.min(sure, 0.7);
  const long = raw.durationMs >= 3000 ? checked : Math.min(checked, 0.45);
  return roundTo(
    Math.max(0.3, raw.scenes.length < MOST_SCENES ? long : long * 0.5),
    2
  );
};

/** Null only for a video without a length. */
export const measurePace = (
  raw: RawReference,
  list: CutList
): Measured<PaceNumbers> | null => {
  if (raw.durationMs <= 0) {
    return null;
  }
  const times = list.cuts.map((cut) => cut.atMs);
  const edges = [0, ...times, raw.durationMs];
  const shots = edges.slice(1).map((end, index) => end - edges[index]);
  return {
    value: {
      cutsPerMinute: roundTo(times.length / (raw.durationMs / 60_000), 1),
      averageShotMs: Math.round(mean(shots)),
      medianShotMs: Math.round(median(shots)),
      longestShotMs: Math.round(Math.max(...shots)),
      hookCuts: times.filter((time) => time < HOOK_MS).length,
      ...silenceNumbers(raw),
    },
    confidence: confidenceOf(raw, list),
    moments: momentsAt(
      raw.frames,
      times.length > 0 ? times : [0, raw.durationMs / 2]
    ),
  };
};
