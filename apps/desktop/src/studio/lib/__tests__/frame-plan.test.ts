import { describe, expect, test } from "bun:test";
import {
  type Canvas2D,
  EMPTY_FRAME_STATE,
  layoutFrame,
} from "@/studio/lib/compositor";
import {
  drawPlannedFrame,
  type Picture,
  planFrame,
  plannedPictures,
} from "@/studio/lib/frame-plan";
import { transitionLook } from "@/studio/lib/transition-look";
import { createDefaultEdit, type VideoEdit } from "@/studio/types";

const BOUNDS = { primaryDurationMs: 10_000 };

/** Clip a (1000-3000) then b (5000-8000), cut at output 2000. */
const edit = (): VideoEdit => {
  const result = createDefaultEdit(10_000);
  result.frame = {
    ...result.frame,
    background: { type: "none" },
    padding: 0,
    shadow: 0,
  };
  result.camera = { ...result.camera, show: false };
  result.zoom = { ...result.zoom, enabled: false };
  result.clips = [
    { id: "a", sourceStart: 1000, sourceEnd: 3000, speed: 1 },
    {
      id: "b",
      sourceStart: 5000,
      sourceEnd: 8000,
      speed: 1,
      transitionIn: { type: "dip-black", durationMs: 1000 },
    },
  ];
  return result;
};

describe("planFrame", () => {
  test("outside a transition plans the clip under the playhead", () => {
    const plan = planFrame(edit(), BOUNDS, null, 500);
    expect(plan.transition).toBeNull();
    expect(plan.main?.key).toBe("a");
    expect(plan.main?.sourceMs).toBe(1500);
    expect(plan.recordingMs).toBe(1500);
    expect(plannedPictures(plan).map((picture) => picture.key)).toEqual(["a"]);
  });

  test("in a transition plans both sides with the look of the moment", () => {
    const plan = planFrame(edit(), BOUNDS, null, 1750);
    expect(plan.transition?.look).toEqual(transitionLook("dip-black", 0.25));
    expect(plan.transition?.from).toMatchObject({ key: "a", sourceMs: 2750 });
    expect(plan.transition?.to).toMatchObject({ key: "b", sourceMs: 4750 });
    expect(plannedPictures(plan).map((picture) => picture.key)).toEqual([
      "a",
      "b",
    ]);
    // The camera and zoom follow the clip under the playhead.
    expect(plan.main?.key).toBe("a");
    expect(plan.recordingMs).toBe(2750);
  });

  test("past the end there is nothing to draw", () => {
    const plan = planFrame(edit(), BOUNDS, null, 6000);
    expect(plan.main).toBeNull();
    expect(plan.recordingMs).toBeNull();
    expect(plannedPictures(plan)).toEqual([]);
  });

  test("a clip that is not the recording played forward has no zoom or cursor", () => {
    const reversed = edit();
    reversed.clips[0] = { ...reversed.clips[0], reversed: true };
    const plan = planFrame(reversed, BOUNDS, null, 500);
    expect(plan.main?.state).toEqual(EMPTY_FRAME_STATE);
    expect(plan.recordingMs).toBeNull();
  });
});

const recorder = () => {
  const draws: unknown[][] = [];
  const context = new Proxy(
    {},
    {
      get:
        (_target, property) =>
        (...args: unknown[]) => {
          if (property === "drawImage") {
            draws.push(args);
          }
        },
      set: () => true,
      has: () => true,
    }
  ) as unknown as Canvas2D;
  return { context, draws };
};

const pictureFor = (key: string): Picture => ({
  image: { name: key } as unknown as CanvasImageSource,
  width: 1280,
  height: 720,
});

describe("drawPlannedFrame", () => {
  test("draws the picture of each planned clip", () => {
    const current = edit();
    const layout = layoutFrame(current.frame, 1280, 720, 1280, 720);
    const asked: string[] = [];
    const { context, draws } = recorder();
    current.clips[1] = {
      ...current.clips[1],
      transitionIn: { type: "crossfade", durationMs: 1000 },
    };
    drawPlannedFrame(
      context,
      layout,
      current,
      planFrame(current, BOUNDS, null, 1750),
      {},
      (picture) => {
        asked.push(picture.key);
        return pictureFor(picture.key);
      },
      null
    );
    // Only the two sides are asked for; the main picture is not drawn.
    expect(asked).toEqual(["a", "b"]);
    expect(draws.map((args) => (args[0] as { name: string }).name)).toEqual([
      "a",
      "b",
    ]);
  });

  test("a missing picture draws no image", () => {
    const current = edit();
    const layout = layoutFrame(current.frame, 1280, 720, 1280, 720);
    const { context, draws } = recorder();
    drawPlannedFrame(
      context,
      layout,
      current,
      planFrame(current, BOUNDS, null, 500),
      {},
      () => null,
      null
    );
    expect(draws).toEqual([]);
  });
});
