// One `trak` box: the codec of its sample entry, the edit list shift and the
// samples with their times in microseconds.

import {
  type Box,
  child,
  fourcc,
  readBoxes,
  readTimescale,
  tableCount,
} from "@/studio/lib/mp4-demux/boxes";
import {
  readCompositionOffsets,
  readDecodeTimes,
  readKeyframes,
  readSampleLayout,
  type SampleTables,
} from "@/studio/lib/mp4-demux/sample-tables";
import type { Mp4Sample, Mp4VideoTrack } from "@/studio/lib/mp4-demux/types";

/** Bytes of a visual sample entry before its child boxes. */
const VISUAL_SAMPLE_ENTRY_BYTES = 78;
const MICROSECONDS = 1_000_000;

const hexByte = (value: number): string => value.toString(16).padStart(2, "0");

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

export const readTrack = (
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
