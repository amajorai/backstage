// The sample tables of a track: where every sample is, when it is decoded
// and shown, and which samples are key frames.

import { type Box, tableCount } from "@/studio/lib/mp4-demux/boxes";

/** About nine hours at 60 frames per second. */
const MAX_SAMPLES = 2_000_000;

/** The boxes that say where each sample's bytes are. */
export interface SampleLayoutBoxes {
  stsz: Box;
  stsc: Box;
  /** `stco`, or `co64` with `largeOffsets`. */
  chunkOffsets: Box;
  largeOffsets: boolean;
}

/** File offset and size of every sample, in decode order. */
export const readSampleLayout = (
  view: DataView,
  { stsz, stsc, chunkOffsets, largeOffsets }: SampleLayoutBoxes
): { offsets: Float64Array; sizes: Uint32Array } | null => {
  if (stsz.body + 12 > stsz.end) {
    return null;
  }
  const uniformSize = view.getUint32(stsz.body + 4);
  const sampleCount = view.getUint32(stsz.body + 8);
  if (sampleCount === 0 || sampleCount > MAX_SAMPLES) {
    return null;
  }
  if (uniformSize === 0 && stsz.body + 12 + sampleCount * 4 > stsz.end) {
    return null;
  }
  const chunkCount = tableCount(view, chunkOffsets, largeOffsets ? 8 : 4);
  const runCount = tableCount(view, stsc, 12);
  if (!(chunkCount && runCount)) {
    return null;
  }

  const offsets = new Float64Array(sampleCount);
  const sizes = new Uint32Array(sampleCount);
  let sample = 0;
  let run = 0;
  for (let chunk = 0; chunk < chunkCount && sample < sampleCount; chunk++) {
    // `first_chunk` is 1-based. Move to the last run that starts at or before this chunk.
    while (
      run + 1 < runCount &&
      view.getUint32(stsc.body + 8 + (run + 1) * 12) <= chunk + 1
    ) {
      run += 1;
    }
    const samplesInChunk = view.getUint32(stsc.body + 8 + run * 12 + 4);
    let at = largeOffsets
      ? Number(view.getBigUint64(chunkOffsets.body + 8 + chunk * 8))
      : view.getUint32(chunkOffsets.body + 8 + chunk * 4);
    for (
      let inChunk = 0;
      inChunk < samplesInChunk && sample < sampleCount;
      inChunk++
    ) {
      const size =
        uniformSize === 0
          ? view.getUint32(stsz.body + 12 + sample * 4)
          : uniformSize;
      offsets[sample] = at;
      sizes[sample] = size;
      at += size;
      sample += 1;
    }
  }
  return sample === sampleCount ? { offsets, sizes } : null;
};

/**
 * Expands a run-length table of (sample count, value) entries such as `stts`
 * and `ctts` into one value per sample, for the first `sampleCount` samples.
 * `covered` is how many samples the table reached; null when it is cut short.
 */
export const expandRuns = (
  view: DataView,
  table: Box,
  sampleCount: number,
  signed: boolean
): { values: Float64Array; covered: number } | null => {
  const count = tableCount(view, table, 8);
  if (count === null) {
    return null;
  }
  const values = new Float64Array(sampleCount);
  let sample = 0;
  for (let index = 0; index < count && sample < sampleCount; index++) {
    const at = table.body + 8 + index * 8;
    const repeat = view.getUint32(at);
    const value = signed ? view.getInt32(at + 4) : view.getUint32(at + 4);
    const end = Math.min(sample + repeat, sampleCount);
    values.fill(value, sample, end);
    sample = end;
  }
  return { values, covered: sample };
};

/** Decode time and duration of every sample in media ticks. */
export const readDecodeTimes = (
  view: DataView,
  stts: Box,
  sampleCount: number
): { times: Float64Array; durations: Float64Array } | null => {
  const runs = expandRuns(view, stts, sampleCount, false);
  if (runs?.covered !== sampleCount) {
    return null;
  }
  const times = new Float64Array(sampleCount);
  for (let sample = 1; sample < sampleCount; sample++) {
    times[sample] = (times[sample - 1] ?? 0) + (runs.values[sample - 1] ?? 0);
  }
  return { times, durations: runs.values };
};

/** Presentation offset of every sample in media ticks (all zero without `ctts`). */
export const readCompositionOffsets = (
  view: DataView,
  ctts: Box | null,
  sampleCount: number
): Float64Array | null =>
  ctts
    ? // Version 0 says unsigned, but writers store negative offsets there too.
      (expandRuns(view, ctts, sampleCount, true)?.values ?? null)
    : new Float64Array(sampleCount);

/** Which samples are key frames. Without `stss` every sample is one. */
export const readKeyframes = (
  view: DataView,
  stss: Box | null,
  sampleCount: number
): Uint8Array | null => {
  const flags = new Uint8Array(sampleCount);
  if (!stss) {
    flags.fill(1);
    return flags;
  }
  const count = tableCount(view, stss, 4);
  if (count === null) {
    return null;
  }
  for (let index = 0; index < count; index++) {
    const number = view.getUint32(stss.body + 8 + index * 4);
    if (number >= 1 && number <= sampleCount) {
      flags[number - 1] = 1;
    }
  }
  return flags;
};
