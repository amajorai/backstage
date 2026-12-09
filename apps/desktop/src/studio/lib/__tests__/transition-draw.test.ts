import { describe, expect, test } from "bun:test";
import {
  type Canvas2D,
  drawFrame,
  EMPTY_FRAME_STATE,
  type FrameSources,
  layoutFrame,
  type Rect,
} from "@/studio/lib/compositor";
import { drawTransition } from "@/studio/lib/transition-draw";
import { transitionLook } from "@/studio/lib/transition-look";
import { createDefaultEdit, type VideoEdit } from "@/studio/types";

// What a transition paints, read from a recording 2D context: the order of
// the two pictures, the alpha each is painted with, the clip of a wipe and
// the colour of a dip. The preview and the export both draw through
// `drawFrame`, so this is what both show.

interface Call {
  name: string;
  args: unknown[];
}

const createRecorder = () => {
  const calls: Call[] = [];
  const values = new Map<string | symbol, unknown>();
  const context = new Proxy(
    {},
    {
      get: (_target, property) => {
        if (values.has(property)) {
          return values.get(property);
        }
        return (...args: unknown[]) => {
          calls.push({ name: String(property), args });
        };
      },
      set: (_target, property, value) => {
        values.set(property, value);
        calls.push({ name: `set:${String(property)}`, args: [value] });
        return true;
      },
      has: () => true,
    }
  ) as unknown as Canvas2D;
  return { context, calls };
};

const VIDEO: Rect = { x: 0, y: 0, width: 1280, height: 720 };
const OUTGOING = { name: "outgoing" } as unknown as CanvasImageSource;
const INCOMING = { name: "incoming" } as unknown as CanvasImageSource;

interface Painted {
  side: string;
  rect: Rect;
  alpha: unknown;
}

/** Draws `look` and records which side was painted where, with its alpha. */
const draw = (
  look: ReturnType<typeof transitionLook>
): { calls: Call[]; painted: Painted[] } => {
  const { context, calls } = createRecorder();
  const painted: Painted[] = [];
  drawTransition(context, VIDEO, look, (side, rect) => {
    painted.push({
      side,
      rect,
      alpha: calls.filter((c) => c.name === "set:globalAlpha").at(-1)?.args[0],
    });
  });
  return { calls, painted };
};

describe("drawTransition", () => {
  test("a crossfade paints the outgoing clip, then the incoming one faded", () => {
    const { calls, painted } = draw(transitionLook("crossfade", 0.4));
    expect(painted.map((p) => p.side)).toEqual(["from", "to"]);
    expect(painted[0].alpha).toBe(1);
    expect(painted[1].alpha).toBeCloseTo(0.4);
    expect(painted[0].rect).toEqual(VIDEO);
    // The rect is black first, so a missing picture shows black.
    expect(calls[0].name).toBe("set:fillStyle");
    expect(calls[0].args[0]).toBe("#000000");
  });

  test("a dip to black paints one clip and black over it", () => {
    const { calls, painted } = draw(transitionLook("dip-black", 0.25));
    expect(painted.map((p) => p.side)).toEqual(["from"]);
    const fills = calls.filter((c) => c.name === "fillRect");
    // The background black, then the overlay.
    expect(fills.length).toBe(2);
    const alphas = calls
      .filter((c) => c.name === "set:globalAlpha")
      .map((c) => c.args[0]);
    expect(alphas.at(-1)).toBeCloseTo(0.5);
  });

  test("at the middle of a dip only black shows", () => {
    const { painted } = draw(transitionLook("dip-black", 0.5));
    // The incoming picture is painted, fully covered by the overlay.
    expect(painted.map((p) => p.side)).toEqual(["to"]);
  });

  test("a wipe clips the incoming clip to the uncovered band", () => {
    const { calls, painted } = draw(transitionLook("wipe-left", 0.5));
    expect(painted.map((p) => p.side)).toEqual(["from", "to"]);
    const rects = calls.filter((c) => c.name === "rect");
    expect(rects.map((c) => c.args)).toEqual([[640, 0, 640, 720]]);
  });

  test("a wipe that has not started does not paint the incoming clip", () => {
    const { painted } = draw(transitionLook("wipe-right", 0));
    expect(painted.map((p) => p.side)).toEqual(["from"]);
  });

  test("a slide paints each picture shifted", () => {
    const { painted } = draw(transitionLook("slide-left", 0.5));
    expect(painted[0].rect.x).toBeCloseTo(-640);
    expect(painted[1].rect.x).toBeCloseTo(640);
  });
});

const plainEdit = (): VideoEdit => {
  const edit = createDefaultEdit(10_000);
  edit.frame = { ...edit.frame, background: { type: "none" }, padding: 0 };
  edit.frame.shadow = 0;
  edit.camera = { ...edit.camera, show: false };
  return edit;
};

const sources = (display: CanvasImageSource): FrameSources => ({
  display,
  displayWidth: 1920,
  displayHeight: 1080,
});

describe("drawFrame with a transition", () => {
  test("draws both clips instead of the single video", () => {
    const edit = plainEdit();
    const layout = layoutFrame(edit.frame, 1280, 720, 1920, 1080);
    const { context, calls } = createRecorder();
    drawFrame(
      context,
      layout,
      edit,
      sources(OUTGOING),
      EMPTY_FRAME_STATE,
      null,
      {
        look: transitionLook("slide-right", 0.5),
        from: { sources: sources(OUTGOING), state: EMPTY_FRAME_STATE },
        to: { sources: sources(INCOMING), state: EMPTY_FRAME_STATE },
      }
    );
    const draws = calls
      .filter((c) => c.name === "drawImage")
      .map((c) => [c.args[0], ...(c.args.slice(5) as number[])]);
    expect(draws).toEqual([
      [OUTGOING, 640, 0, 1280, 720],
      [INCOMING, -640, 0, 1280, 720],
    ]);
  });

  test("without a transition draws the single video once", () => {
    const edit = plainEdit();
    const layout = layoutFrame(edit.frame, 1280, 720, 1920, 1080);
    const { context, calls } = createRecorder();
    drawFrame(context, layout, edit, sources(OUTGOING), EMPTY_FRAME_STATE);
    const draws = calls.filter((c) => c.name === "drawImage");
    expect(draws.map((c) => c.args[0])).toEqual([OUTGOING]);
  });
});
