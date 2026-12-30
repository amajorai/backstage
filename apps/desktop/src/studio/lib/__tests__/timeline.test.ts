import { describe, expect, test } from "bun:test";
import {
  MIN_CLIP_SOURCE_MS,
  normalizeClips,
  outputDuration,
  outputToSource,
  removeClip,
  removeOutputRange,
  setClipSpeed,
  sourceRangeToOutputRanges,
  sourceToOutput,
  sourceToOutputSnapped,
  splitAtOutput,
  trimClipEnd,
  trimClipStart,
} from "@/studio/lib/timeline";
import type { Clip } from "@/studio/types";

const clip = (
  id: string,
  sourceStart: number,
  sourceEnd: number,
  speed = 1
): Clip => ({ id, sourceStart, sourceEnd, speed });

let nextId = 0;
const createId = (): string => {
  nextId += 1;
  return `new-${nextId}`;
};

describe("output and source time", () => {
  // 0-1000 at 1x (1000 out), cut 1000-2000, 2000-4000 at 2x (1000 out)
  const clips = [clip("a", 0, 1000), clip("b", 2000, 4000, 2)];

  test("output duration adds clips at their speed", () => {
    expect(outputDuration(clips)).toBe(2000);
  });

  test("output time maps into the right clip", () => {
    expect(outputToSource(clips, 500)?.sourceMs).toBe(500);
    expect(outputToSource(clips, 1000)?.clip.id).toBe("b");
    expect(outputToSource(clips, 1000)?.sourceMs).toBe(2000);
    expect(outputToSource(clips, 1500)?.sourceMs).toBe(3000);
  });

  test("output time outside the video clamps to its ends", () => {
    expect(outputToSource(clips, -50)?.sourceMs).toBe(0);
    expect(outputToSource(clips, 99_999)?.sourceMs).toBe(4000);
    expect(outputToSource([], 0)).toBeNull();
  });

  test("source time inside a cut has no output time", () => {
    expect(sourceToOutput(clips, 1500)).toBeNull();
    expect(sourceToOutputSnapped(clips, 1500)).toBe(1000);
    expect(sourceToOutput(clips, 3000)).toBe(1500);
    expect(sourceToOutputSnapped(clips, 9000)).toBe(2000);
  });

  test("round trip keeps the time", () => {
    for (const outputMs of [0, 250, 999, 1000, 1001, 1750]) {
      const position = outputToSource(clips, outputMs);
      expect(position).not.toBeNull();
      expect(sourceToOutput(clips, position?.sourceMs ?? -1)).toBeCloseTo(
        outputMs,
        6
      );
    }
  });

  test("a source range spanning a cut gives one output span per clip", () => {
    expect(sourceRangeToOutputRanges(clips, 500, 3000)).toEqual([
      { start: 500, end: 1000 },
      { start: 1000, end: 1500 },
    ]);
    expect(sourceRangeToOutputRanges(clips, 1200, 1800)).toEqual([]);
  });
});

describe("editing clips", () => {
  test("split cuts one clip in two at the playhead", () => {
    const result = splitAtOutput([clip("a", 0, 1000)], 400, createId);
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      id: "a",
      sourceStart: 0,
      sourceEnd: 400,
    });
    expect(result[1]).toMatchObject({ sourceStart: 400, sourceEnd: 1000 });
    expect(result[1].id).not.toBe("a");
    expect(outputDuration(result)).toBe(1000);
  });

  test("a split keeps the transition and fade in left, the fade out right", () => {
    const whole: Clip = {
      ...clip("b", 1000, 5000),
      transitionIn: { type: "crossfade", durationMs: 400 },
      fadeInMs: 300,
      fadeOutMs: 600,
      volume: 0.5,
    };
    const [, left, right] = splitAtOutput(
      [clip("a", 0, 1000), whole],
      3000,
      () => "right"
    );
    expect(left).toEqual({
      ...clip("b", 1000, 3000),
      transitionIn: { type: "crossfade", durationMs: 400 },
      fadeInMs: 300,
      volume: 0.5,
    });
    expect(right).toEqual({
      ...clip("right", 3000, 5000),
      fadeOutMs: 600,
      volume: 0.5,
    });
  });

  test("split respects speed", () => {
    const result = splitAtOutput([clip("a", 0, 2000, 2)], 250, createId);
    expect(result[0].sourceEnd).toBe(500);
    expect(result[1].speed).toBe(2);
  });

  test("split too close to an edge changes nothing", () => {
    const clips = [clip("a", 0, 1000)];
    expect(splitAtOutput(clips, MIN_CLIP_SOURCE_MS / 2, createId)).toEqual(
      clips
    );
    expect(splitAtOutput(clips, 1000 - 1, createId)).toEqual(clips);
  });

  test("the last clip cannot be removed", () => {
    const clips = [clip("a", 0, 1000), clip("b", 1000, 2000)];
    expect(removeClip(clips, "a")).toEqual([clips[1]]);
    expect(removeClip([clips[1]], "b")).toEqual([clips[1]]);
  });

  test("trim stays inside the neighbours and keeps a minimum length", () => {
    const clips = [clip("a", 0, 1000), clip("b", 1500, 3000)];
    expect(trimClipStart(clips, "b", 200)[1].sourceStart).toBe(1000);
    expect(trimClipStart(clips, "b", 5000)[1].sourceStart).toBe(
      3000 - MIN_CLIP_SOURCE_MS
    );
    expect(trimClipEnd(clips, "a", 9000, 3000)[0].sourceEnd).toBe(1500);
    expect(trimClipEnd(clips, "a", -10, 3000)[0].sourceEnd).toBe(
      MIN_CLIP_SOURCE_MS
    );
    expect(trimClipEnd(clips, "b", 9000, 3000)[1].sourceEnd).toBe(3000);
  });

  test("speed is clamped to the legal range", () => {
    const clips = [clip("a", 0, 1000)];
    expect(setClipSpeed(clips, "a", 100)[0].speed).toBe(8);
    expect(setClipSpeed(clips, "a", 0)[0].speed).toBe(0.25);
  });

  test("removing an output range inside one clip leaves head and tail", () => {
    const result = removeOutputRange([clip("a", 0, 1000)], 300, 600, createId);
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      id: "a",
      sourceStart: 0,
      sourceEnd: 300,
    });
    expect(result[1]).toMatchObject({ sourceStart: 600, sourceEnd: 1000 });
    expect(outputDuration(result)).toBe(700);
  });

  test("removing an output range across clips drops what is inside", () => {
    const clips = [
      clip("a", 0, 1000),
      clip("b", 1000, 2000),
      clip("c", 2000, 3000),
    ];
    const result = removeOutputRange(clips, 500, 2500, createId);
    expect(result.map((c) => [c.sourceStart, c.sourceEnd])).toEqual([
      [0, 500],
      [2500, 3000],
    ]);
  });

  test("removing everything is refused", () => {
    const clips = [clip("a", 0, 1000)];
    expect(removeOutputRange(clips, 0, 1000, createId)).toEqual(clips);
  });

  test("normalize sorts, removes overlaps and drops slivers", () => {
    const result = normalizeClips(
      [clip("b", 800, 2000), clip("a", 0, 1000), clip("c", 2000, 2010)],
      1800
    );
    expect(result.map((c) => [c.id, c.sourceStart, c.sourceEnd])).toEqual([
      ["a", 0, 1000],
      ["b", 1000, 1800],
    ]);
  });
});
