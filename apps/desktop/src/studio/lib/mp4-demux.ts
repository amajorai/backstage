// Minimal MP4 (ISO BMFF) reader for the exporter.
//
// The exporter decodes a recording frame by frame with WebCodecs, which is
// many times faster than seeking a <video> element once per frame. A
// `VideoDecoder` needs what a container holds: the codec configuration and,
// per frame, where its bytes are, when it is shown and whether it is a key
// frame. This file reads exactly that from the sample table of the first
// H.264 video track. Nothing else of the format is interpreted.
//
// Anything it does not understand (fragmented files, other codecs, a broken
// table) gives `null`, and the caller falls back to the <video> element.

export interface ByteSource {
  /** Bytes from `offset`, at most `length`. Shorter only at the end of the file. */
  read: (offset: number, length: number) => Promise<Uint8Array>;
}

export interface Mp4Sample {
  /** Position of the frame's bytes in the file. */
  offset: number;
  size: number;
  /** Decode time in microseconds. */
  dtsUs: number;
  /** Presentation time in microseconds, edit list applied. */
  ptsUs: number;
  durationUs: number;
  keyframe: boolean;
}

export interface Mp4VideoTrack {
  /** WebCodecs codec string, for example `avc1.64002a`. */
  codec: string;
  /** The `avcC` record: `VideoDecoderConfig.description`. */
  description: Uint8Array;
  width: number;
  height: number;
  /** In decode order, the order a decoder must be fed. */
  samples: Mp4Sample[];
}

interface Box {
  type: string;
  /** First byte after the box header. */
  body: number;
  /** First byte after the box. */
  end: number;
}

/** A `moov` larger than this is not a recording we made: give up. */
const MAX_MOOV_BYTES = 96 * 1024 * 1024;
/** About nine hours at 60 frames per second. */
const MAX_SAMPLES = 2_000_000;
const MAX_TOP_LEVEL_BOXES = 256;
const BOX_HEADER_BYTES = 8;
const LARGE_BOX_HEADER_BYTES = 16;
/** Bytes of a visual sample entry before its child boxes. */
const VISUAL_SAMPLE_ENTRY_BYTES = 78;
const MICROSECONDS = 1_000_000;

const fourcc = (view: DataView, at: number): string =>
  String.fromCharCode(
    view.getUint8(at),
    view.getUint8(at + 1),
    view.getUint8(at + 2),
    view.getUint8(at + 3)
  );

const hexByte = (value: number): string => value.toString(16).padStart(2, "0");

/** Child boxes in `[from, to)`. Stops quietly at the first malformed header. */
const readBoxes = (view: DataView, from: number, to: number): Box[] => {
  const boxes: Box[] = [];
  let at = from;
  while (at + BOX_HEADER_BYTES <= to) {
    let size = view.getUint32(at);
    let header = BOX_HEADER_BYTES;
    if (size === 1) {
      if (at + LARGE_BOX_HEADER_BYTES > to) {
        break;
      }
      size = Number(view.getBigUint64(at + BOX_HEADER_BYTES));
      header = LARGE_BOX_HEADER_BYTES;
    } else if (size === 0) {
      size = to - at;
    }
    if (size < header || at + size > to) {
      break;
    }
    boxes.push({
      type: fourcc(view, at + 4),
      body: at + header,
      end: at + size,
    });
    at += size;
  }
  return boxes;
};

const child = (view: DataView, parent: Box, type: string): Box | null =>
  readBoxes(view, parent.body, parent.end).find((box) => box.type === type) ??
  null;

/** Entry count of a "full box" table, or null when the table is cut short. */
const tableCount = (
  view: DataView,
  box: Box,
  entryBytes: number,
  countAt = 4
): number | null => {
  if (box.body + countAt + 4 > box.end) {
    return null;
  }
  const count = view.getUint32(box.body + countAt);
  if (box.body + countAt + 4 + count * entryBytes > box.end) {
    return null;
  }
  return count;
};

interface CodecInfo {
  codec: string;
  description: Uint8Array;
  width: number;
  height: number;
}

const readCodec = (view: DataView, stsd: Box): CodecInfo | null => {
  // version and flags (4), entry count (4), then the first sample entry.
  const [entry] = readBoxes(view, stsd.body + 8, stsd.end);
  if (!entry || (entry.type !== "avc1" && entry.type !== "avc3")) {
    return null;
  }
  if (entry.body + VISUAL_SAMPLE_ENTRY_BYTES > entry.end) {
    return null;
  }
  const width = view.getUint16(entry.body + 24);
  const height = view.getUint16(entry.body + 26);
  const config = readBoxes(
    view,
    entry.body + VISUAL_SAMPLE_ENTRY_BYTES,
    entry.end
  ).find((box) => box.type === "avcC");
  if (!config || config.end - config.body < 4 || width < 2 || height < 2) {
    return null;
  }
  const description = new Uint8Array(
    view.buffer.slice(
      view.byteOffset + config.body,
      view.byteOffset + config.end
    )
  );
  const codec = `avc1.${hexByte(description[1] ?? 0)}${hexByte(
    description[2] ?? 0
  )}${hexByte(description[3] ?? 0)}`;
  return { codec, description, width, height };
};

/** Start time shift of the track in media ticks, from the edit list. */
const readEditShift = (
  view: DataView,
  trak: Box,
  mediaTimescale: number,
  movieTimescale: number
): number => {
  const edts = child(view, trak, "edts");
  const elst = edts ? child(view, edts, "elst") : null;
  if (!elst) {
    return 0;
  }
  const version = view.getUint8(elst.body);
  const entryBytes = version === 1 ? 20 : 12;
  const count = tableCount(view, elst, entryBytes);
  if (count === null) {
    return 0;
  }
  let delayTicks = 0;
  for (let index = 0; index < count; index++) {
    const at = elst.body + 8 + index * entryBytes;
    const duration =
      version === 1 ? Number(view.getBigUint64(at)) : view.getUint32(at);
    const mediaTime =
      version === 1 ? Number(view.getBigInt64(at + 8)) : view.getInt32(at + 4);
    if (mediaTime < 0) {
      // An empty edit: the track starts later in the presentation.
      delayTicks +=
        movieTimescale > 0 ? (duration * mediaTimescale) / movieTimescale : 0;
      continue;
    }
    // The first real edit says which media time is presentation time zero.
    return delayTicks - mediaTime;
  }
  return delayTicks;
};

interface SampleTables {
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
const readSampleLayout = (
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
const readDecodeTimes = (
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
const readCompositionOffsets = (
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
const readKeyframes = (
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

const readTimescale = (view: DataView, header: Box): number => {
  // mvhd and mdhd share this layout: version 1 has 64-bit dates before it.
  const version = view.getUint8(header.body);
  const at = header.body + (version === 1 ? 20 : 12);
  return at + 4 <= header.end ? view.getUint32(at) : 0;
};

const readTrack = (
  view: DataView,
  trak: Box,
  movieTimescale: number
): Mp4VideoTrack | null => {
  const mdia = child(view, trak, "mdia");
  const hdlr = mdia ? child(view, mdia, "hdlr") : null;
  const mdhd = mdia ? child(view, mdia, "mdhd") : null;
  const minf = mdia ? child(view, mdia, "minf") : null;
  const stbl = minf ? child(view, minf, "stbl") : null;
  if (!(hdlr && mdhd && stbl) || hdlr.body + 12 > hdlr.end) {
    return null;
  }
  if (fourcc(view, hdlr.body + 8) !== "vide") {
    return null;
  }
  const timescale = readTimescale(view, mdhd);
  const stsd = child(view, stbl, "stsd");
  const stts = child(view, stbl, "stts");
  const stsc = child(view, stbl, "stsc");
  const stsz = child(view, stbl, "stsz");
  const stco = child(view, stbl, "stco");
  const co64 = child(view, stbl, "co64");
  const chunkOffsets = stco ?? co64;
  if (!(timescale > 0 && stsd && stts && stsc && stsz && chunkOffsets)) {
    return null;
  }
  const codec = readCodec(view, stsd);
  if (!codec) {
    return null;
  }
  const tables: SampleTables = {
    view,
    stts,
    ctts: child(view, stbl, "ctts"),
    stsc,
    stsz,
    chunkOffsets,
    largeOffsets: stco === null,
    stss: child(view, stbl, "stss"),
  };
  const layout = readSampleLayout(tables);
  if (!layout) {
    return null;
  }
  const count = layout.sizes.length;
  const decode = readDecodeTimes(view, stts, count);
  const composition = readCompositionOffsets(view, tables.ctts, count);
  const keyframes = readKeyframes(view, tables.stss, count);
  if (!(decode && composition && keyframes && keyframes[0] === 1)) {
    return null;
  }
  const shift = readEditShift(view, trak, timescale, movieTimescale);
  const toUs = (ticks: number): number =>
    Math.round((ticks * MICROSECONDS) / timescale);

  const samples: Mp4Sample[] = [];
  for (let index = 0; index < count; index++) {
    const dts = decode.times[index] ?? 0;
    samples.push({
      offset: layout.offsets[index] ?? 0,
      size: layout.sizes[index] ?? 0,
      dtsUs: toUs(dts),
      ptsUs: toUs(dts + (composition[index] ?? 0) + shift),
      durationUs: toUs(decode.durations[index] ?? 0),
      keyframe: keyframes[index] === 1,
    });
  }
  return { ...codec, samples };
};

/** The first H.264 video track of a `moov` box (bytes include its header). */
export const parseMoov = (moov: Uint8Array): Mp4VideoTrack | null => {
  const view = new DataView(moov.buffer, moov.byteOffset, moov.byteLength);
  const [root] = readBoxes(view, 0, moov.byteLength);
  if (!root || root.type !== "moov") {
    return null;
  }
  const mvhd = child(view, root, "mvhd");
  const movieTimescale = mvhd ? readTimescale(view, mvhd) : 0;
  for (const box of readBoxes(view, root.body, root.end)) {
    if (box.type !== "trak") {
      continue;
    }
    const track = readTrack(view, box, movieTimescale);
    if (track) {
      return track;
    }
  }
  return null;
};

/**
 * Finds `moov` by walking the top-level boxes (a few small reads, also when
 * `moov` sits after the media data) and reads the video track from it.
 */
export const readVideoTrack = async (
  source: ByteSource
): Promise<Mp4VideoTrack | null> => {
  let at = 0;
  for (let index = 0; index < MAX_TOP_LEVEL_BOXES; index++) {
    const head = await source.read(at, LARGE_BOX_HEADER_BYTES);
    if (head.byteLength < BOX_HEADER_BYTES) {
      return null;
    }
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    let size = view.getUint32(0);
    const type = fourcc(view, 4);
    if (size === 1) {
      if (head.byteLength < LARGE_BOX_HEADER_BYTES) {
        return null;
      }
      size = Number(view.getBigUint64(BOX_HEADER_BYTES));
    }
    if (type === "moov") {
      if (size < BOX_HEADER_BYTES || size > MAX_MOOV_BYTES) {
        return null;
      }
      const moov = await source.read(at, size);
      return moov.byteLength === size ? parseMoov(moov) : null;
    }
    if (size < BOX_HEADER_BYTES) {
      // Size 0 means "to the end of the file": nothing can follow.
      return null;
    }
    at += size;
  }
  return null;
};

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
