// Looking up samples by presentation time.

import type { Mp4Sample } from "@/studio/lib/mp4-demux/types";

/**
 * Index into `samples` of the frame on screen at `timeUs`: the one with the
 * latest presentation time that is not after it. `order` is the samples'
 * indices sorted by presentation time (see `presentationOrder`).
 */
export const frameIndexAt = (
  samples: readonly Mp4Sample[],
  order: readonly number[] | Uint32Array,
  timeUs: number
): number => {
  let low = 0;
  let high = order.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const sample = samples[order[middle] ?? 0];
    if (sample && sample.ptsUs <= timeUs) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return order[low] ?? 0;
};

/** Sample indices sorted by presentation time. */
export const presentationOrder = (
  samples: readonly Mp4Sample[]
): Uint32Array => {
  const order = new Uint32Array(samples.length);
  for (let index = 0; index < samples.length; index++) {
    order[index] = index;
  }
  return order.sort(
    (a, b) => (samples[a]?.ptsUs ?? 0) - (samples[b]?.ptsUs ?? 0)
  );
};

/**
 * Where decoding has to start to show sample `target`: the last key frame
 * that is fed before it and shown at or before it.
 */
export const keyframeBefore = (
  samples: readonly Mp4Sample[],
  target: number
): number => {
  const wanted = samples[target];
  if (!wanted) {
    return 0;
  }
  for (let index = Math.min(target, samples.length - 1); index > 0; index--) {
    const sample = samples[index];
    if (sample?.keyframe && sample.ptsUs <= wanted.ptsUs) {
      return index;
    }
  }
  return 0;
};
