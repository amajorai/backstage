import { describe, expect, test } from "bun:test";
import type { ScreenSegment } from "@/studio/lib/native";
import { placeTrack, type RecordedSpan } from "@/studio/recorder/track-sync";

// These tests prove the arithmetic. How exactly a real MediaRecorder and a
// real ffmpeg report their times needs a real recording.

/** How long after the last screen frame the device paused, per pause. */
const PAUSE_MS = [400, 2500, 90, 7000, 1200];
/** How long before the next first screen frame the device resumed. */
const RESUME_MS = [1500, 300, 4000, 800, 2600];
/** How late the page noted a start and an end; no two are the same. */
const START_NOTED_LATE_MS = [0, 4, 1, 3, 2, 5];
const END_NOTED_LATE_MS = [3, 1, 4, 2, 5, 0];
/** Far below one frame of a 30 fps camera (33 ms). */
const MAX_DRIFT_MS = 10;

/** Six stretches of about ten seconds with five slow pauses between them. */
const pausedTake = () => {
  const segments: ScreenSegment[] = [];
  /** When the device really recorded. */
  const real: RecordedSpan[] = [];
  let screenStart = 100_000;
  let deviceStart = screenStart + 120;
  for (let i = 0; i <= PAUSE_MS.length; i++) {
    const durationMs = 10_000 - i * 100;
    segments.push({ startedAtEpochMs: screenStart, durationMs });
    const screenEnd = screenStart + durationMs;
    const deviceEnd = screenEnd + (PAUSE_MS[i] ?? 0);
    real.push({ startEpochMs: deviceStart, endEpochMs: deviceEnd });
    deviceStart = deviceEnd + 3000;
    screenStart = deviceStart + (RESUME_MS[i] ?? 0);
  }
  const noted = real.map((span, i) => ({
    startEpochMs: span.startEpochMs + START_NOTED_LATE_MS[i],
    endEpochMs: span.endEpochMs + END_NOTED_LATE_MS[i],
  }));
  return { segments, real, noted };
};

/** The real moment of a position in the device file. */
const epochOf = (real: readonly RecordedSpan[], mediaMs: number): number => {
  let left = mediaMs;
  for (const [index, { startEpochMs, endEpochMs }] of real.entries()) {
    const length = endEpochMs - startEpochMs;
    if (left < length || index === real.length - 1) {
      return startEpochMs + left;
    }
    left -= length;
  }
  return Number.NaN;
};

describe("placeTrack", () => {
  test("five slow pauses do not add up", () => {
    const { segments, real, noted } = pausedTake();
    const placement = placeTrack(noted, segments);
    const pieces = placement?.pieces ?? [];
    expect(pieces).toHaveLength(segments.length);

    let screenMs = 0;
    for (const [index, segment] of segments.entries()) {
      const piece = pieces[index];
      const shownAt = (placement?.offsetMs ?? 0) + piece.atMs;
      const belongsAt =
        screenMs + epochOf(real, piece.mediaStartMs) - segment.startedAtEpochMs;
      expect(Math.abs(shownAt - belongsAt)).toBeLessThan(MAX_DRIFT_MS);
      screenMs += segment.durationMs;
    }
    // With one offset for the whole file the last stretch was this far off.
    const last = pieces.at(-1);
    expect((last?.mediaStartMs ?? 0) - (last?.atMs ?? 0)).toBeGreaterThan(
      20_000
    );
  });

  test("a device that started late keeps its offset", () => {
    expect(
      placeTrack(
        [
          { startEpochMs: 1250, endEpochMs: 2000 },
          { startEpochMs: 5000, endEpochMs: 6000 },
        ],
        [
          { startedAtEpochMs: 1000, durationMs: 1000 },
          { startedAtEpochMs: 5000, durationMs: 1000 },
        ]
      )
    ).toEqual({
      offsetMs: 250,
      pieces: [
        { mediaStartMs: 0, mediaEndMs: 750, atMs: 0 },
        { mediaStartMs: 750, mediaEndMs: 1750, atMs: 750 },
      ],
    });
  });

  test("a resume that failed leaves nothing in the track", () => {
    const placement = placeTrack(
      [
        { startEpochMs: 0, endEpochMs: 1000 },
        // The device ran while the screen did not come back.
        { startEpochMs: 3000, endEpochMs: 4000 },
        { startEpochMs: 8000, endEpochMs: 9000 },
      ],
      [
        { startedAtEpochMs: 0, durationMs: 1000 },
        { startedAtEpochMs: 8000, durationMs: 1000 },
      ]
    );
    expect(placement?.pieces).toEqual([
      { mediaStartMs: 0, mediaEndMs: 1000, atMs: 0 },
      { mediaStartMs: 2000, mediaEndMs: 3000, atMs: 1000 },
    ]);
  });

  test("without times there is nothing to place", () => {
    expect(placeTrack([], [])).toBeNull();
    expect(
      placeTrack([], [{ startedAtEpochMs: 0, durationMs: 1000 }])
    ).toBeNull();
    expect(placeTrack([{ startEpochMs: 0, endEpochMs: 1000 }], [])).toBeNull();
  });
});
