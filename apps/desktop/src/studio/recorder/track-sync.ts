// Keeps the camera and the microphone in step with the screen over pauses.
//
// The screen recorder and the webview recorders cannot pause and resume at
// the same moment: a native pause or resume can take seconds, and the screen
// file has nothing of that time. One offset for the whole file would add up
// every such delay. So both sides note when they recorded, on the same clock,
// and each stretch of a device file gets its own place on the screen track.
// What the device recorded while the screen did not is left out. Pure:
// covered by `__tests__/track-sync.test.ts`.

import type { finalizeWebviewTrack, ScreenSegment } from "@/studio/lib/native";

/** A time in which a device recorded, in epoch milliseconds. */
export interface RecordedSpan {
  startEpochMs: number;
  endEpochMs: number;
}

/** One kept part of a device file and its place in the finished file. */
export type TrackPiece = NonNullable<
  Parameters<typeof finalizeWebviewTrack>[0]["pieces"]
>[number];

export interface TrackPlacement {
  /** Where the finished file starts on the screen track. */
  offsetMs: number;
  pieces: TrackPiece[];
}

/** Shorter than any video frame or audio block. */
const MIN_PIECE_MS = 1;
/** Rust takes no more (`media/track_pieces.rs`). */
const MAX_PIECES = 200;

/**
 * Where the parts of a device file belong on the screen track. Both lists are
 * in recording order. The device file holds its spans one after the other,
 * and the screen track its segments. null when nothing can be placed; the
 * file is then used whole with its first offset.
 */
export const placeTrack = (
  spans: readonly RecordedSpan[],
  segments: readonly ScreenSegment[]
): TrackPlacement | null => {
  const placed: TrackPiece[] = [];
  let mediaMs = 0;
  for (const span of spans) {
    let screenMs = 0;
    for (const { startedAtEpochMs, durationMs } of segments) {
      const start = Math.max(span.startEpochMs, startedAtEpochMs);
      const end = Math.min(span.endEpochMs, startedAtEpochMs + durationMs);
      if (end - start >= MIN_PIECE_MS) {
        placed.push({
          mediaStartMs: mediaMs + start - span.startEpochMs,
          mediaEndMs: mediaMs + end - span.startEpochMs,
          atMs: screenMs + start - startedAtEpochMs,
        });
      }
      screenMs += durationMs;
    }
    mediaMs += span.endEpochMs - span.startEpochMs;
  }
  if (placed.length === 0 || placed.length > MAX_PIECES) {
    return null;
  }
  const offsetMs = Math.round(placed[0].atMs);
  return {
    offsetMs,
    pieces: placed.map((piece) => ({
      ...piece,
      atMs: Math.max(0, piece.atMs - offsetMs),
    })),
  };
};
