import { describe, expect, test } from "bun:test";
import { planCuts } from "@/studio/ai/cut-plan";
import { planRestore } from "@/studio/ai/restore-plan";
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

const FADE = { type: "crossfade", durationMs: 400 } as const;

/** One clip of 0-5000 with 1000-2000 cut out. */
const CUT: Clip[] = [clip("a", 0, 1000), clip("b", 2000, 5000)];

describe("plan restore", () => {
  test("restoring a whole cut joins the two clips again", () => {
    const plan = planRestore(CUT, [{ start: 1000, end: 2000 }], 5000, ids());
    expect(plan.clips).toEqual([clip("a", 0, 5000)]);
    expect(plan.restored).toEqual([{ start: 1000, end: 2000 }]);
    expect(plan.addedOutputMs).toBe(1000);
  });

  test("cut then restore gives back the clips that were cut", () => {
    const original = [clip("a", 0, 5000)];
    const range = { start: 1000, end: 2000 };
    const { clips } = planCuts(original, [range], ids());
    expect(planRestore(clips, [range], 5000, ids()).clips).toEqual(original);
  });

  test("cut then restore gives a clip with fades back as it was", () => {
    const original = [{ ...clip("a", 0, 5000), fadeInMs: 500, fadeOutMs: 800 }];
    const range = { start: 1000, end: 2000 };
    const { clips } = planCuts(original, [range], ids());
    expect(planRestore(clips, [range], 5000, ids()).clips).toEqual(original);
  });

  test("clips of an older cut, with the same fades on both, still join", () => {
    const fades = { fadeInMs: 500, fadeOutMs: 800 };
    const clips = CUT.map((item) => ({ ...item, ...fades }));
    const plan = planRestore(clips, [{ start: 1000, end: 2000 }], 5000, ids());
    expect(plan.clips).toEqual([{ ...clip("a", 0, 5000), ...fades }]);
  });

  test("a fade set at the cut itself keeps the clips apart", () => {
    const clips = [{ ...CUT[0], fadeOutMs: 300 }, CUT[1]];
    const plan = planRestore(clips, [{ start: 1000, end: 2000 }], 5000, ids());
    expect(plan.clips).toEqual([
      { ...clip("a", 0, 2000), fadeOutMs: 300 },
      clip("b", 2000, 5000),
    ]);
  });

  test("a range touching one side extends that clip only", () => {
    expect(
      planRestore(CUT, [{ start: 1000, end: 1500 }], 5000, ids()).clips
    ).toEqual([clip("a", 0, 1500), clip("b", 2000, 5000)]);
    expect(
      planRestore(CUT, [{ start: 1500, end: 2000 }], 5000, ids()).clips
    ).toEqual([clip("a", 0, 1000), clip("b", 1500, 5000)]);
  });

  test("a range inside a cut becomes a new clip where it was said", () => {
    const plan = planRestore(CUT, [{ start: 1200, end: 1500 }], 5000, ids());
    expect(plan.clips).toEqual([
      clip("a", 0, 1000),
      clip("new-1", 1200, 1500),
      clip("b", 2000, 5000),
    ]);
    expect(plan.addedOutputMs).toBe(300);
  });

  test("a sliver shorter than a clip can be does not come back", () => {
    const plan = planRestore(CUT, [{ start: 1200, end: 1230 }], 5000, ids());
    expect(plan.clips).toEqual(CUT);
    expect(plan.restored).toEqual([]);
  });

  test("what is already in the video changes nothing", () => {
    const plan = planRestore(CUT, [{ start: 0, end: 500 }], 5000, ids());
    expect(plan.clips).toEqual(CUT);
    expect(plan.addedOutputMs).toBe(0);
  });

  test("ranges are clamped to the recording", () => {
    expect(
      planRestore([clip("a", 300, 1000)], [{ start: -500, end: 300 }], 1200)
        .clips
    ).toEqual([clip("a", 0, 1000)]);
    expect(
      planRestore([clip("a", 0, 1000)], [{ start: 900, end: 9999 }], 1200).clips
    ).toEqual([clip("a", 0, 1200)]);
  });

  test("clips at different speeds stay apart and time counts at the speed", () => {
    const clips = [clip("a", 0, 1000, 2), clip("b", 2000, 5000)];
    const plan = planRestore(clips, [{ start: 1000, end: 2000 }], 5000, ids());
    expect(plan.clips).toEqual([clip("a", 0, 2000, 2), clip("b", 2000, 5000)]);
    expect(plan.addedOutputMs).toBe(500);
  });

  test("joining drops the transition of the cut that is gone, keeps the first", () => {
    const clips: Clip[] = [
      { ...clip("a", 0, 1000), transitionIn: FADE },
      { ...clip("b", 2000, 5000), transitionIn: FADE },
    ];
    const plan = planRestore(clips, [{ start: 1000, end: 2000 }], 5000, ids());
    expect(plan.clips).toEqual([{ ...clip("a", 0, 5000), transitionIn: FADE }]);
  });

  test("a new clip never copies a transition or a fade", () => {
    const clips: Clip[] = [
      { ...clip("a", 0, 1000), transitionIn: FADE, fadeInMs: 500 },
      clip("b", 2000, 5000),
    ];
    const plan = planRestore(clips, [{ start: 1200, end: 1500 }], 5000, ids());
    expect(plan.clips[1]).toEqual(clip("new-1", 1200, 1500));
  });

  test("after a reorder the clip before the gap grows, nothing moves", () => {
    const clips = [clip("b", 2000, 5000), clip("a", 0, 1000)];
    const plan = planRestore(clips, [{ start: 1000, end: 2000 }], 5000, ids());
    expect(plan.clips).toEqual([clip("b", 2000, 5000), clip("a", 0, 2000)]);
  });

  test("other media on the main track is not recording time", () => {
    const image: Clip = { ...clip("image", 0, 3000), mediaId: "asset-1" };
    const clips = [clip("a", 0, 1000), image, clip("b", 2000, 5000)];
    const plan = planRestore(clips, [{ start: 1000, end: 2000 }], 5000, ids());
    expect(plan.clips).toEqual([
      clip("a", 0, 2000),
      image,
      clip("b", 2000, 5000),
    ]);
  });

  test("with no recording clip at all nothing can come back", () => {
    const image: Clip = { ...clip("image", 0, 3000), mediaId: "asset-1" };
    const plan = planRestore([image], [{ start: 0, end: 2000 }], 5000, ids());
    expect(plan.clips).toEqual([image]);
    expect(plan.restored).toEqual([]);
  });

  test("the input clips are not changed", () => {
    const clips = CUT.map((item) => ({ ...item }));
    planRestore(clips, [{ start: 1000, end: 2000 }], 5000, ids());
    expect(clips).toEqual(CUT);
  });
});
