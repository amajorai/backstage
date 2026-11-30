// Frame sources for the exporter: "give me the picture of this track at this
// time", one output frame after the other.
//
// Two readers behind one interface:
// - decoder: reads the MP4 sample table itself and decodes sequentially with
//   WebCodecs. Frames come as fast as the decoder runs (measured about ten
//   times faster than seeking), and it does not depend on timers or on the
//   window being visible.
// - seek: a <video> element moved to each frame. Slow, but plays everything
//   the webview plays. Used when the decoder cannot take the file, and taken
//   over mid-export if the decoder fails.
//
// The parts live in `frame-reader/`: the ranged HTTP source, the decoder
// reader and the seek reader.

import { createDecoderFrameReader } from "@/studio/lib/frame-reader/decoder-reader";
import { createSeekFrameReader } from "@/studio/lib/frame-reader/seek-reader";
import type {
  FrameReader,
  ReaderTrackInfo,
} from "@/studio/lib/frame-reader/types";

export {
  createDecoderFrameReader,
  createDecoderReader,
} from "@/studio/lib/frame-reader/decoder-reader";
export { createHttpSource } from "@/studio/lib/frame-reader/http-source";
export {
  createSeekFrameReader,
  sourceFrameNumber,
} from "@/studio/lib/frame-reader/seek-reader";
export type {
  FrameReader,
  ReaderFrame,
  ReaderTrackInfo,
} from "@/studio/lib/frame-reader/types";

/**
 * The fastest reader that works for this file. If the decoder fails in the
 * middle of an export, the seek reader takes over from that frame on.
 */
export const openFrameReader = async (
  url: string,
  track: ReaderTrackInfo,
  signal?: AbortSignal
): Promise<FrameReader> => {
  let active: FrameReader =
    (await createDecoderFrameReader(url, signal)) ??
    (await createSeekFrameReader(url, track));
  return {
    get kind() {
      return active.kind;
    },
    frameAt: async (mediaMs) => {
      try {
        return await active.frameAt(mediaMs);
      } catch (error) {
        if (active.kind !== "decoder" || signal?.aborted) {
          throw error;
        }
        active.close();
        active = await createSeekFrameReader(url, track);
        return active.frameAt(mediaMs);
      }
    },
    close: () => active.close(),
  };
};
