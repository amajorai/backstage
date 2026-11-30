// The sample tables of a track: where every sample is, when it is decoded
// and shown, and which samples are key frames.

import { type Box, tableCount } from "@/studio/lib/mp4-demux/boxes";

/** About nine hours at 60 frames per second. */
const MAX_SAMPLES = 2_000_000;

export interface SampleTables {
  view: DataView;
  stts: Box;
  ctts: Box | null;
  stsc: Box;
  stsz: Box;
  chunkOffsets: Box;
  largeOffsets: boolean;
  stss: Box | null;
}

/** File offset and size of every sample, in decode order. */
export const readSampleLayout = (
  tables: SampleTables
): { offsets: Float64Array; sizes: Uint32Array } | null => {
  const { view, stsz, stsc, chunkOffsets, largeOffsets } = tables;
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

/** Decode time and duration of every sample in media ticks. */
export const readDecodeTimes = (
  view: DataView,
  stts: Box,
  sampleCount: number
): { times: Float64Array; durations: Float64Array } | null => {
  const count = tableCount(view, stts, 8);
  if (count === null) {
    return null;
  }
  const times = new Float64Array(sampleCount);
  const durations = new Float64Array(sampleCount);
  let sample = 0;
  let time = 0;
  for (let index = 0; index < count && sample < sampleCount; index++) {
    const at = stts.body + 8 + index * 8;
    const repeat = view.getUint32(at);
    const delta = view.getUint32(at + 4);
    for (let n = 0; n < repeat && sample < sampleCount; n++) {
      times[sample] = time;
      durations[sample] = delta;
      time += delta;
      sample += 1;
    }
  }
  return sample === sampleCount ? { times, durations } : null;
};

/** Presentation offset of every sample in media ticks (all zero without `ctts`). */
export const readCompositionOffsets = (
  view: DataView,
  ctts: Box | null,
  sampleCount: number
): Float64Array | null => {
  const result = new Float64Array(sampleCount);
  if (!ctts) {
    return result;
  }
  const count = tableCount(view, ctts, 8);
  if (count === null) {
    return null;
  }
  let sample = 0;
  for (let index = 0; index < count && sample < sampleCount; index++) {
    const at = ctts.body + 8 + index * 8;
    const repeat = view.getUint32(at);
    // Version 0 says unsigned, but writers store negative offsets there too.
    const offset = view.getInt32(at + 4);
    for (let n = 0; n < repeat && sample < sampleCount; n++) {
      result[sample] = offset;
      sample += 1;
    }
  }
  return result;
};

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
