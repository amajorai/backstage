import { describe, expect, test } from "bun:test";
import { mergeRanges, planCuts, visibleRanges } from "@/studio/ai/cut-plan";
import {
  outputDuration,
  sourceToOutput,
  sourceToOutputSnapped,
} from "@/studio/lib/timeline";
import type { Clip } from "@/studio/types";

const ids = () => {
  let counter = 0;
  return () => {
    counter += 1;
    return `new-${counter}`;
  };
};

const clip = (
  id: string,
  sourceStart: number,
  sourceEnd: number,
  speed = 1
): Clip => ({ id, sourceStart, sourceEnd, speed });

describe("merge ranges", () => {
  test("overlapping and touching ranges merge, empty ones go", () => {
    expect(
      mergeRanges([
        { start: 500, end: 700 },
        { start: 100, end: 300 },
        { start: 300, end: 400 },
        { start: 650, end: 900 },
        { start: 1000, end: 1000 },
      ])
    ).toEqual([
      { start: 100, end: 400 },
      { start: 500, end: 900 },
    ]);
  });
});

describe("plan cuts", () => {
  test("one clip, two silences: three pieces, the first keeps the clip id", () => {
    const plan = planCuts(
      [clip("a", 0, 10_000)],
      [
        { start: 2000, end: 3000 },
        { start: 6000, end: 6500 },
      ],
      ids()
    );
    expect(plan.clips).toEqual([
      clip("a", 0, 2000),
      clip("new-1", 3000, 6000),
      clip("new-2", 6500, 10_000),
    ]);
    expect(plan.count).toBe(2);
    expect(plan.removedOutputMs).toBe(1500);
    expect(outputDuration(plan.clips)).toBe(8500);
  });

  test("several clips with speeds: ranges land in source time, output shrinks by range / speed", () => {
    const clips = [
      clip("fast", 0, 10_000, 2),
      clip("slow", 15_000, 20_000, 0.5),
    ];
    const before = outputDuration(clips); // 5000 + 10000
    const plan = planCuts(
      clips,
      [
        { start: 4000, end: 5000 }, // inside "fast": 500 ms of output
        { start: 12_000, end: 16_000 }, // mostly in the gap, 1000 ms of "slow": 2000 ms output
      ],
      ids()
    );
    expect(plan.clips).toEqual([
      clip("fast", 0, 4000, 2),
      clip("new-1", 5000, 10_000, 2),
      clip("slow", 16_000, 20_000, 0.5),
    ]);
    expect(plan.removedOutputMs).toBe(2500);
    expect(outputDuration(plan.clips)).toBe(before - 2500);
    // What was after the cuts is now earlier in the output by exactly the cut.
    expect(sourceToOutput(clips, 17_000)).toBe(5000 + 4000);
    expect(sourceToOutput(plan.clips, 17_000)).toBe(5000 + 4000 - 2500);
    expect(plan.applied).toEqual([
      { start: 4000, end: 5000 },
      { start: 15_000, end: 16_000 },
    ]);
    expect(plan.count).toBe(2);
  });

  test("a range across two clips cuts the end of one and the start of the next", () => {
    const plan = planCuts(
      [clip("a", 0, 5000), clip("b", 5000, 9000)],
      [{ start: 4000, end: 6000 }],
      ids()
    );
    expect(plan.clips).toEqual([clip("a", 0, 4000), clip("b", 6000, 9000)]);
    expect(plan.count).toBe(1);
    expect(plan.applied).toEqual([{ start: 4000, end: 6000 }]);
  });

  test("a range that starts at a clip's start keeps the clip id on what is left", () => {
    const plan = planCuts([clip("a", 1000, 5000)], [{ start: 0, end: 2000 }]);
    expect(plan.clips).toEqual([clip("a", 2000, 5000)]);
  });

  test("slivers shorter than the minimum clip length are cut with the range", () => {
    const plan = planCuts(
      [clip("a", 0, 10_000)],
      [
        { start: 20, end: 3000 },
        { start: 3030, end: 9000 },
      ],
      ids()
    );
    // 0-20 and 3000-3030 are too short to keep.
    expect(plan.clips).toEqual([clip("a", 9000, 10_000)]);
    expect(plan.removedOutputMs).toBe(9000);
  });

  test("ranges outside every clip change nothing and count nothing", () => {
    const clips = [clip("a", 1000, 2000)];
    const plan = planCuts(clips, [{ start: 3000, end: 4000 }]);
    expect(plan.clips).toEqual(clips);
    expect(plan.count).toBe(0);
    expect(plan.removedOutputMs).toBe(0);
  });

  test("a cut that would remove everything is refused", () => {
    const clips = [clip("a", 0, 1000), clip("b", 2000, 3000)];
    const plan = planCuts(clips, [{ start: 0, end: 3000 }]);
    expect(plan.clips).toEqual(clips);
    expect(plan.count).toBe(0);
  });

  test("a transition stays on the first piece of a split clip only", () => {
    const fade = { type: "crossfade", durationMs: 400 } as const;
    const plan = planCuts(
      [clip("a", 0, 5000), { ...clip("b", 5000, 9000), transitionIn: fade }],
      [{ start: 6000, end: 7000 }],
      ids()
    );
    expect(plan.clips).toEqual([
      clip("a", 0, 5000),
      { ...clip("b", 5000, 6000), transitionIn: fade },
      clip("new-1", 7000, 9000),
    ]);
  });

  test("the sound fades at the ends of the clip, not at the cuts", () => {
    const plan = planCuts(
      [{ ...clip("a", 0, 10_000), fadeInMs: 500, fadeOutMs: 800 }],
      [
        { start: 2000, end: 3000 },
        { start: 6000, end: 6500 },
      ],
      ids()
    );
    expect(plan.clips).toEqual([
      { ...clip("a", 0, 2000), fadeInMs: 500 },
      clip("new-1", 3000, 6000),
      { ...clip("new-2", 6500, 10_000), fadeOutMs: 800 },
    ]);
  });

  test("the input clips are not changed", () => {
    const clips = [clip("a", 0, 10_000)];
    const copy = structuredClone(clips);
    planCuts(clips, [{ start: 100, end: 200 }], ids());
    expect(clips).toEqual(copy);
  });
});

describe("visible ranges", () => {
  test("only the parts inside clips, split at clip edges", () => {
    const clips = [clip("a", 0, 1000), clip("b", 2000, 3000, 2)];
    expect(
      visibleRanges(clips, [
        { start: 500, end: 2500 },
        { start: 3500, end: 4000 },
      ])
    ).toEqual([
      { start: 500, end: 1000 },
      { start: 2000, end: 2500 },
    ]);
    // In output time the second piece starts right where the first clip ends.
    expect(sourceToOutputSnapped(clips, 2000)).toBe(1000);
  });
});
