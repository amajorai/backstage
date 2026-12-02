// Seek reader: a <video> element moved to each frame. Slow, but plays
// everything the webview plays.

import type {
  FrameReader,
  ReaderTrackInfo,
} from "@/studio/lib/frame-reader/types";
import { clamp } from "@/studio/lib/math";
import {
  createVideoElement,
  loadVideo,
  releaseVideo,
  seekVideo,
} from "@/studio/lib/media-element";

const FALLBACK_FPS = 60;

/**
 * Number of the source frame shown at `seconds`. The exporter compares frame
 * numbers, so a 60 fps export of a 30 fps recording seeks once per source
 * frame and not once per output frame.
 */
export const sourceFrameNumber = (seconds: number, fps: number): number =>
  Math.floor(seconds * fps + 1e-6);

export const createSeekFrameReader = async (
  url: string,
  track: ReaderTrackInfo
): Promise<FrameReader> => {
  const video = createVideoElement();
  await loadVideo(video, url, "Loading the recording");

  const fps =
    Number.isFinite(track.fps) && track.fps >= 1 ? track.fps : FALLBACK_FPS;
  const lastFrame = Math.max(
    0,
    sourceFrameNumber(track.durationMs / 1000, fps) - 1
  );
  let shown = -1;

  return {
    kind: "seek",
    frameAt: async (mediaMs) => {
      const wanted = clamp(
        sourceFrameNumber(Math.max(0, mediaMs) / 1000, fps),
        0,
        lastFrame
      );
      if (wanted !== shown) {
        // The middle of the frame: a time on the boundary can land on the
        // frame before it.
        await seekVideo(video, (wanted + 0.5) / fps, "Seeking the recording");
        shown = wanted;
      }
      return {
        image: video,
        width: video.videoWidth,
        height: video.videoHeight,
      };
    },
    close: () => releaseVideo(video),
  };
};
