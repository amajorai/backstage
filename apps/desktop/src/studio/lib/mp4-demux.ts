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
//
// The parts live in `mp4-demux/`: box reading, the sample tables, the track
// and the sample lookups.

import {
  BOX_HEADER_BYTES,
  child,
  fourcc,
  LARGE_BOX_HEADER_BYTES,
  readBoxes,
  readTimescale,
} from "@/studio/lib/mp4-demux/boxes";
import { readTrack } from "@/studio/lib/mp4-demux/track";
import type { ByteSource, Mp4VideoTrack } from "@/studio/lib/mp4-demux/types";

export {
  frameIndexAt,
  keyframeBefore,
  presentationOrder,
} from "@/studio/lib/mp4-demux/sample-lookup";
export type {
  ByteSource,
  Mp4Sample,
  Mp4VideoTrack,
} from "@/studio/lib/mp4-demux/types";

/** A `moov` larger than this is not a recording we made: give up. */
const MAX_MOOV_BYTES = 96 * 1024 * 1024;
const MAX_TOP_LEVEL_BOXES = 256;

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
