import { describe, expect, test } from "bun:test";
import type { SceneScore } from "@/studio/lib/native-reference";
import { findCuts, type TimedPrint } from "@/studio/references/measure/cuts";
import { printFrame } from "@/studio/references/measure/frame-print";
import type { Pixels } from "@/studio/references/measure/pixels";
import { createImage, fillBox, mix, noise, page, scene } from "./synthetic";

const DURATION = 12_000;

/** A still every second, from half a second on. */
const printsOf = (imageAt: (atMs: number) => Pixels): TimedPrint[] =>
  Array.from({ length: DURATION / 1000 }, (_, index) => {
    const atMs = 500 + index * 1000;
    return { atMs, burst: 0, print: printFrame(imageAt(atMs)) };
  });

/** Shots that start at `starts`, each with a picture that drifts slowly. */
const shots =
  (starts: readonly number[]) =>
  (atMs: number): Pixels => {
    const shot = starts.filter((start) => start <= atMs).length;
    return createImage(scene(shot * 3 + 1, { shift: atMs / 8000 }));
  };

const score = (atMs: number, value: number, around: number): SceneScore => ({
  atMs,
  score: value,
  around,
});

const timesOf = (scenes: SceneScore[], prints: TimedPrint[]) =>
  findCuts({ scenes, durationMs: DURATION }, prints).cuts.map(
    (cut) => cut.atMs
  );

describe("findCuts", () => {
  test("finds hard cuts at their times and leaves noise out", () => {
    const scenes = [
      score(1200, 0.06, 0.01),
      score(4000, 0.5, 0.01),
      score(6300, 0.07, 0.02),
      score(9000, 0.3, 0.02),
    ];
    expect(timesOf(scenes, printsOf(shots([4000, 9000])))).toEqual([
      4000, 9000,
    ]);
  });

  test("fast action gives no cuts, and a cut inside it still counts", () => {
    const action = Array.from({ length: 200 }, (_, index) =>
      score(2000 + index * 33, 0.1 + noise(index) * 0.16, 0.18)
    );
    const scenes = [...action, score(5003, 0.72, 0.18)].sort(
      (a, b) => a.atMs - b.atMs
    );
    expect(timesOf(action, printsOf(shots([])))).toEqual([]);
    expect(timesOf(scenes, printsOf(shots([5003])))).toEqual([5003]);
  });

  test("a flash inside one shot is no cut", () => {
    const scenes = [score(5000, 0.5, 0.04), score(5066, 0.46, 0.04)];
    expect(timesOf(scenes, printsOf(shots([])))).toEqual([]);
  });

  test("a flash between two shots is one cut", () => {
    const scenes = [score(5000, 0.5, 0.04), score(5066, 0.46, 0.04)];
    expect(timesOf(scenes, printsOf(shots([5000])))).toHaveLength(1);
  });

  test("finds a dissolve that has no peak", () => {
    const prints = printsOf((atMs) => {
      const shift = atMs / 8000;
      const first = createImage(scene(1, { shift, base: [60, 80, 160] }));
      const second = createImage(scene(2, { shift, base: [180, 110, 60] }));
      const amount = Math.min(1, Math.max(0, (atMs - 4600) / 1800));
      return mix(first, second, amount);
    });
    const { cuts } = findCuts({ scenes: [], durationMs: DURATION }, prints);
    expect(cuts).toHaveLength(1);
    expect(cuts[0].gradual).toBe(true);
    expect(Math.abs(cuts[0].atMs - 5500)).toBeLessThanOrEqual(1000);
  });

  test("a window that opens on a screen recording is no cut", () => {
    const prints = printsOf((atMs) => {
      const image = createImage(page(1));
      if (atMs >= 5000) {
        const window = { left: 160, top: 80, right: 480, bottom: 300 };
        fillBox(image, window, [30, 40, 60]);
      }
      return image;
    });
    expect(timesOf([score(5000, 0.3, 0)], prints)).toEqual([]);
  });

  test("another page on a screen recording is no cut", () => {
    const prints = printsOf((atMs) => createImage(page(atMs >= 7000 ? 2 : 1)));
    expect(timesOf([score(7000, 0.35, 0)], prints)).toEqual([]);
  });

  test("the fade at the very start is no cut", () => {
    expect(timesOf([score(40, 0.6, 0.02)], printsOf(shots([])))).toEqual([]);
  });
});
