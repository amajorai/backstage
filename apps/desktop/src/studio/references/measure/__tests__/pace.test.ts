import { describe, expect, test } from "bun:test";
import type { RawReference } from "@/studio/lib/native-reference";
import { measurePace } from "@/studio/references/measure/pace";
import {
  planBurstReads,
  planFirstReads,
  spreadStills,
} from "@/studio/references/measure/text-plan";

const RAW: RawReference = {
  durationMs: 60_000,
  width: 1920,
  height: 1080,
  fps: 30,
  hasAudio: true,
  scenes: [],
  frames: Array.from({ length: 60 }, (_, index) => ({
    atMs: 500 + index * 1000,
    name: `f_${index}.jpg`,
    burst: 0,
  })),
  silences: [
    { startMs: 0, endMs: 3000 },
    { startMs: 20_000, endMs: 21_500 },
    { startMs: 40_000, endMs: 40_500 },
  ],
  loudness: null,
};

const cutsAt = (...times: number[]) => ({
  cuts: times.map((atMs) => ({ atMs, gradual: false })),
  doubtful: 0,
});

describe("measurePace", () => {
  test("counts cuts, shots and pauses", () => {
    const pace = measurePace(RAW, cutsAt(2000, 4000, 30_000));
    expect(pace?.value).toEqual({
      cutsPerMinute: 3,
      averageShotMs: 15_000,
      medianShotMs: 14_000,
      longestShotMs: 30_000,
      hookCuts: 2,
      // The silence before the first word is no pause between words.
      longestSilenceMs: 1500,
      silenceShare: 0.083,
    });
    expect(pace?.confidence).toBeGreaterThan(0.9);
    expect(pace?.moments.map((moment) => moment.atMs)).toEqual([
      2000, 4000, 30_000,
    ]);
    expect(pace?.moments[2].frame).toBe("f_29.jpg");
  });

  test("says nothing about pauses without sound", () => {
    const pace = measurePace({ ...RAW, hasAudio: false }, cutsAt());
    expect(pace?.value.longestSilenceMs).toBeNull();
    expect(pace?.value.silenceShare).toBeNull();
    expect(pace?.value.longestShotMs).toBe(60_000);
  });

  test("is less sure when many of the cuts are doubtful", () => {
    const list = { ...cutsAt(5000, 10_000), doubtful: 2 };
    expect(measurePace(RAW, list)?.confidence).toBeLessThan(0.6);
  });
});

describe("the stills the text finder reads", () => {
  const burst = (number: number, fromMs: number) =>
    Array.from({ length: 16 }, (_, index) => ({
      atMs: fromMs + index * 125,
      name: `b${number}_${index}.jpg`,
      burst: number,
    }));
  const bursts = [1, 2, 3, 4, 5, 6].flatMap((number) =>
    burst(number, number * 9000)
  );

  test("stays within 90 reads and looks closer at the opening", () => {
    const frames = [
      ...Array.from({ length: 300 }, (_, index) => ({
        atMs: index * 1000,
        name: `f_${index}.jpg`,
        burst: 0,
      })),
      ...bursts,
    ];
    const first = planFirstReads(frames);
    const second = planBurstReads(frames, [30_000, 46_000]);
    expect(first).toHaveLength(40);
    expect(first.filter((frame) => frame.atMs < 5000).length).toBeGreaterThan(
      4
    );
    expect(first.length + second.flat().length).toBeLessThanOrEqual(90);
    // 27 to 29 s is the run closest to one of the captions.
    expect(
      second
        .map((run) => run[0].burst)
        .slice(0, 2)
        .sort()
    ).toEqual([3, 5]);
  });

  test("a short video also uses the stills of its runs", () => {
    const frames = [
      { atMs: 1000, name: "a.jpg", burst: 0 },
      { atMs: 3000, name: "b.jpg", burst: 0 },
      ...burst(1, 1500),
    ];
    const chosen = spreadStills(frames);
    expect(chosen.length).toBeGreaterThan(4);
    for (const [index, frame] of chosen.slice(1).entries()) {
      expect(frame.atMs - chosen[index].atMs).toBeGreaterThanOrEqual(400);
    }
  });
});
