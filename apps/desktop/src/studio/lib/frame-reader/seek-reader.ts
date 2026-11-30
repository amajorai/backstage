// Seek reader: a <video> element moved to each frame. Slow, but plays
// everything the webview plays.

import type {
  FrameReader,
  ReaderTrackInfo,
} from "@/studio/lib/frame-reader/types";
import { clamp } from "@/studio/lib/math";

const MEDIA_LOAD_TIMEOUT_MS = 20_000;
const SEEK_TIMEOUT_MS = 10_000;
const FALLBACK_FPS = 60;

const waitForEvent = (
  target: EventTarget,
  successEvent: string,
  timeoutMs: number,
  what: string
): Promise<void> =>
  new Promise((resolve, reject) => {
    const cleanup = (): void => {
      clearTimeout(timer);
      target.removeEventListener(successEvent, onSuccess);
      target.removeEventListener("error", onError);
    };
    const onSuccess = (): void => {
      cleanup();
      resolve();
    };
    const onError = (): void => {
      cleanup();
      reject(new Error(`${what} failed`));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`${what} timed out`));
    }, timeoutMs);
    target.addEventListener(successEvent, onSuccess, { once: true });
    target.addEventListener("error", onError, { once: true });
  });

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
  const video = document.createElement("video");
  // The asset protocol is another origin: without CORS mode the canvas that
  // draws this video becomes tainted and cannot be read or encoded.
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.preload = "auto";
  video.playsInline = true;
  const loaded = waitForEvent(
    video,
    "loadeddata",
    MEDIA_LOAD_TIMEOUT_MS,
    "Loading the recording"
  );
  video.src = url;
  await loaded;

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
        const seeked = waitForEvent(
          video,
          "seeked",
          SEEK_TIMEOUT_MS,
          "Seeking the recording"
        );
        // The middle of the frame: a time on the boundary can land on the
        // frame before it.
        video.currentTime = (wanted + 0.5) / fps;
        await seeked;
        shown = wanted;
      }
      return {
        image: video,
        width: video.videoWidth,
        height: video.videoHeight,
      };
    },
    close: () => {
      video.pause();
      video.removeAttribute("src");
      video.load();
    },
  };
};
