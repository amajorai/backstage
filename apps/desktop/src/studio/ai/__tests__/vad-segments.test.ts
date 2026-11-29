import { describe, expect, test } from "bun:test";
import {
  findSilences,
  MIN_SPEECH_MS,
  silencesBetween,
  speechSegments,
  speechThreshold,
} from "@/studio/ai/vad-segments";

/** Probabilities from a compact pattern: one value per 10 ms frame. */
const frames = (...runs: [value: number, count: number][]): Float32Array => {
  const values: number[] = [];
  for (const [value, count] of runs) {
    for (let index = 0; index < count; index++) {
      values.push(value);
    }
  }
  return Float32Array.from(values);
};

describe("speech threshold", () => {
  test("sensitivity 0.5 is Silero's own 0.5, higher sensitivity needs less", () => {
    expect(speechThreshold(0.5)).toBeCloseTo(0.5, 6);
    expect(speechThreshold(1)).toBeCloseTo(0.15, 6);
    expect(speechThreshold(0)).toBeCloseTo(0.85, 6);
    expect(speechThreshold(0.8)).toBeLessThan(speechThreshold(0.2));
  });

  test("out of range sensitivities are clamped", () => {
    expect(speechThreshold(-3)).toBeCloseTo(0.85, 6);
    expect(speechThreshold(9)).toBeCloseTo(0.15, 6);
  });
});

describe("speech segments", () => {
  test("a wobble between the off and on thresholds does not split speech (hysteresis)", () => {
    const probabilities = frames(
      [0.05, 10],
      [0.9, 20],
      [0.4, 5], // below on (0.5) but above off (0.35): still speech
      [0.9, 20],
      [0.05, 10]
    );
    expect(
      speechSegments(probabilities, 10, { onThreshold: 0.5, minSpeechMs: 0 })
    ).toEqual([{ start: 100, end: 550 }]);
    // Without hysteresis the same audio is two pieces.
    expect(
      speechSegments(probabilities, 10, {
        onThreshold: 0.5,
        offThreshold: 0.5,
        minSpeechMs: 0,
      })
    ).toEqual([
      { start: 100, end: 300 },
      { start: 350, end: 550 },
    ]);
  });

  test("speech starts at the first frame at the on threshold, not below it", () => {
    const probabilities = frames([0.49, 30], [0.5, 30], [0, 5]);
    expect(
      speechSegments(probabilities, 10, { onThreshold: 0.5, minSpeechMs: 0 })
    ).toEqual([{ start: 300, end: 600 }]);
  });

  test("speech still going at the end of the audio ends with the audio", () => {
    const probabilities = frames([0, 5], [0.95, 40]);
    expect(
      speechSegments(probabilities, 32, { onThreshold: 0.5, minSpeechMs: 0 })
    ).toEqual([{ start: 160, end: 1440 }]);
  });

  test("bursts shorter than the minimum speech length are dropped", () => {
    const shortBurst = Math.floor((MIN_SPEECH_MS - 1) / 10);
    const probabilities = frames(
      [0, 20],
      [0.9, shortBurst],
      [0, 20],
      [0.9, 30],
      [0, 20]
    );
    const segments = speechSegments(probabilities, 10, { onThreshold: 0.5 });
    expect(segments).toHaveLength(1);
    expect(segments[0].end - segments[0].start).toBe(300);
  });

  test("gaps shorter than minGapMs are bridged before the length check", () => {
    // Two 80 ms bursts 50 ms apart: each alone is too short, together they count.
    const probabilities = frames([0, 10], [0.9, 8], [0, 5], [0.9, 8], [0, 10]);
    expect(
      speechSegments(probabilities, 10, { onThreshold: 0.5, minGapMs: 60 })
    ).toEqual([{ start: 100, end: 310 }]);
    expect(
      speechSegments(probabilities, 10, { onThreshold: 0.5, minGapMs: 0 })
    ).toEqual([]);
  });

  test("silence everywhere gives no speech", () => {
    expect(
      speechSegments(frames([0.1, 100]), 32, { onThreshold: 0.5 })
    ).toEqual([]);
    expect(
      speechSegments(new Float32Array(0), 32, { onThreshold: 0.5 })
    ).toEqual([]);
  });
});

describe("silences between speech", () => {
  const settings = { minSilenceMs: 500, paddingMs: 100 };

  test("pauses between speech are shrunk by the padding on both sides", () => {
    const speech = [
      { start: 1000, end: 2000 },
      { start: 3000, end: 4000 },
    ];
    expect(silencesBetween(speech, 5000, settings)).toEqual([
      { start: 0, end: 900 },
      { start: 2100, end: 2900 },
      { start: 4100, end: 5000 },
    ]);
  });

  test("pauses shorter than the minimum are kept", () => {
    const speech = [
      { start: 0, end: 1000 },
      { start: 1499, end: 2000 },
      { start: 2500, end: 3000 },
    ];
    expect(silencesBetween(speech, 3000, settings)).toEqual([
      { start: 2100, end: 2400 },
    ]);
  });

  test("padding larger than half the pause leaves nothing to cut", () => {
    const speech = [
      { start: 0, end: 1000 },
      { start: 1600, end: 2000 },
    ];
    expect(
      silencesBetween(speech, 2000, { minSilenceMs: 500, paddingMs: 300 })
    ).toEqual([]);
  });

  test("overlapping or unsorted speech is handled and clamped to the audio", () => {
    const speech = [
      { start: 3000, end: 9999 },
      { start: 500, end: 1500 },
      { start: 1200, end: 2000 },
    ];
    expect(silencesBetween(speech, 4000, settings)).toEqual([
      // The start of the audio has no speech before it: no padding there.
      { start: 0, end: 400 },
      { start: 2100, end: 2900 },
    ]);
  });

  test("no speech at all is one silence over the whole audio", () => {
    expect(silencesBetween([], 3000, settings)).toEqual([
      { start: 0, end: 3000 },
    ]);
  });
});

describe("find silences", () => {
  test("probabilities to silences with the user's settings", () => {
    // 32 ms frames: 1 s silence, 2 s speech, 1.5 s silence, 1 s speech, 0.3 s silence.
    const frameMs = 32;
    const count = (ms: number) => Math.round(ms / frameMs);
    const probabilities = frames(
      [0.02, count(1024)],
      [0.97, count(1984)],
      [0.03, count(1504)],
      [0.92, count(992)],
      [0.01, count(288)]
    );
    const duration = probabilities.length * frameMs;
    const silences = findSilences(probabilities, frameMs, duration, {
      minSilenceMs: 700,
      paddingMs: 150,
      sensitivity: 0.5,
    });
    expect(silences).toEqual([
      { start: 0, end: 1024 - 150 },
      { start: 1024 + 1984 + 150, end: 1024 + 1984 + 1504 - 150 },
    ]);
  });

  test("a higher sensitivity hears quiet speech and finds fewer silences", () => {
    const probabilities = frames([0.02, 40], [0.3, 40], [0.02, 40]);
    const settings = { minSilenceMs: 300, paddingMs: 0 };
    const deaf = findSilences(probabilities, 32, 120 * 32, {
      ...settings,
      sensitivity: 0.2,
    });
    const keen = findSilences(probabilities, 32, 120 * 32, {
      ...settings,
      sensitivity: 0.9,
    });
    expect(deaf).toEqual([{ start: 0, end: 120 * 32 }]);
    expect(keen).toEqual([
      { start: 0, end: 40 * 32 },
      { start: 80 * 32, end: 120 * 32 },
    ]);
  });
});
