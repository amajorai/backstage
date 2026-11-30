// Minimal MP4 (ISO BMFF) reader for the exporter.
//
// The exporter decodes a recording frame by frame with WebCodecs, which is
// many times faster than seeking a <video> element once per frame. A
// `VideoDecoder` needs what a container holds: the codec configuration and,
// per frame, where its bytes are, when it is shown and whether it is a key
// frame. This file finds the `moov` box and reads exactly that from the
// sample table of the first H.264 video track (`mp4-demux/track.ts`). Nothing
// else of the format is interpreted.
//
// Anything it does not understand (fragmented files, other codecs, a broken
// table) gives `null`, and the caller falls back to the <video> element.

import {
  BOX_HEADER_BYTES,
  child,
  LARGE_BOX_HEADER_BYTES,
  readBoxes,
  readBoxHeader,
  readTimescale,
} from "@/studio/lib/mp4-demux/boxes";
import { type Mp4VideoTrack, readTrack } from "@/studio/lib/mp4-demux/track";

export interface ByteSource {
  /** Bytes from `offset`, at most `length`. Shorter only at the end of the file. */
  read: (offset: number, length: number) => Promise<Uint8Array>;
}

/** A `moov` larger than this is not a recording we made: give up. */
const MAX_MOOV_BYTES = 96 * 1024 * 1024;
const MAX_TOP_LEVEL_BOXES = 256;

/** The first H.264 video track of a `moov` box (bytes include its header). */
const parseMoov = (moov: Uint8Array): Mp4VideoTrack | null => {
  const view = new DataView(moov.buffer, moov.byteOffset, moov.byteLength);
  const [root] = readBoxes(view, 0, moov.byteLength);
  if (!root || root.type !== "moov") {
    return null;
  }
  const mvhd = child(view, root, "mvhd");
  const movieTimescale = mvhd ? readTimescale(view, mvhd) : 0;
  for (const box of readBoxes(view, root.body, root.end)) {
    const track =
      box.type === "trak" ? readTrack(view, box, movieTimescale) : null;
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
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    const box = readBoxHeader(view, 0, head.byteLength);
    // Size 0 means "to the end of the file": nothing can follow it.
    if (!box || box.size < BOX_HEADER_BYTES) {
      return null;
    }
    if (box.type === "moov") {
      const moov =
        box.size > MAX_MOOV_BYTES ? null : await source.read(at, box.size);
      return moov?.byteLength === box.size ? parseMoov(moov) : null;
    }
    at += box.size;
  }
  return null;
};
