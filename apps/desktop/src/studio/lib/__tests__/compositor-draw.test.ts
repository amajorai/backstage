import { describe, expect, test } from "bun:test";
import {
  type Canvas2D,
  cameraRect,
  drawFrame,
  type FrameSources,
  type FrameState,
  layoutFrame,
  recordingToOutput,
} from "@/studio/lib/compositor";
import type { ViewState } from "@/studio/lib/zoom";
import {
  type BackgroundStyle,
  createDefaultEdit,
  type VideoEdit,
} from "@/studio/types";

// What one frame paints, read from a recording 2D context: the crop of the
// screen recording for a zoom, the gradient direction, the blurred image
// background, the camera bubble (mirrored or not) and the cursor and click
// rings. Every context here is fresh, so the static layer cache (tested in
// compositor-cache.test.ts) always paints directly on the first frame.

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
        if (property === "createLinearGradient") {
          return (...args: unknown[]) => {
            calls.push({ name: "createLinearGradient", args });
            return {
              addColorStop: (...stop: unknown[]) => {
                calls.push({ name: "addColorStop", args: stop });
              },
            };
          };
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

const WIDTH = 1280;
const HEIGHT = 720;
const DISPLAY = { name: "display" } as unknown as CanvasImageSource;
const CAMERA = { name: "camera" } as unknown as CanvasImageSource;
const BACKGROUND_IMAGE = { name: "bg" } as unknown as CanvasImageSource;

const view = (overrides: Partial<ViewState> = {}): ViewState => ({
  scale: 1,
  cx: 0.5,
  cy: 0.5,
  amount: 0,
  ...overrides,
});

const plainEdit = (
  background: BackgroundStyle = { type: "none" }
): VideoEdit => {
  const edit = createDefaultEdit(10_000);
  edit.frame = { ...edit.frame, background, padding: 0, shadow: 0 };
  edit.camera = { ...edit.camera, show: false };
  return edit;
};

const sources = (overrides: Partial<FrameSources> = {}): FrameSources => ({
  display: DISPLAY,
  displayWidth: 1920,
  displayHeight: 1080,
  ...overrides,
});

const paint = (
  edit: VideoEdit,
  frameSources: FrameSources,
  state: FrameState
): Call[] => {
  const { context, calls } = createRecorder();
  const layout = layoutFrame(edit.frame, WIDTH, HEIGHT, 1920, 1080);
  drawFrame(context, layout, edit, frameSources, state);
  return calls;
};

const drawsOf = (calls: Call[], image: CanvasImageSource): unknown[][] =>
  calls
    .filter((call) => call.name === "drawImage" && call.args[0] === image)
    .map((call) => call.args.slice(1));

const callsNamed = (calls: Call[], name: string): Call[] =>
  calls.filter((call) => call.name === name);

const still = (overrides: Partial<ViewState> = {}): FrameState => ({
  view: view(overrides),
  cursor: null,
  rings: [],
});

describe("screen recording", () => {
  test("without zoom the whole recording fills the video rect", () => {
    const calls = paint(plainEdit(), sources(), still());
    expect(drawsOf(calls, DISPLAY)).toEqual([
      [0, 0, 1920, 1080, 0, 0, WIDTH, HEIGHT],
    ]);
  });

  test("a zoom crops around its centre", () => {
    const calls = paint(
      plainEdit(),
      sources(),
      still({ scale: 2, cx: 0.25, cy: 0.75 })
    );
    // Half the width and height, centred on (480, 810).
    expect(drawsOf(calls, DISPLAY)).toEqual([
      [0, 540, 960, 540, 0, 0, WIDTH, HEIGHT],
    ]);
  });

  test("a recording without a frame or a size is not drawn, the rect is black", () => {
    for (const frameSources of [
      sources({ display: null }),
      sources({ displayWidth: 0 }),
      sources({ displayHeight: 0 }),
    ]) {
      const calls = paint(plainEdit(), frameSources, still());
      expect(drawsOf(calls, DISPLAY)).toEqual([]);
      expect(callsNamed(calls, "fillRect").length).toBeGreaterThan(0);
    }
  });
});

describe("background", () => {
  test("a color fills the frame with that color", () => {
    const calls = paint(
      plainEdit({ type: "color", color: "#224466" }),
      sources(),
      still()
    );
    const fills = calls
      .filter((call) => call.name === "set:fillStyle")
      .map((call) => call.args[0]);
    expect(fills).toContain("#224466");
  });

  test("a gradient runs in the CSS direction of its angle", () => {
    const right = paint(
      plainEdit({ type: "gradient", from: "#000", to: "#fff", angle: 90 }),
      sources(),
      still()
    );
    const [line] = callsNamed(right, "createLinearGradient");
    const rounded = (line.args as number[]).map((n) => Math.round(n));
    // 90deg: left to right across the middle.
    expect(rounded).toEqual([0, 360, 1280, 360]);
    expect(callsNamed(right, "addColorStop").map((c) => c.args)).toEqual([
      [0, "#000"],
      [1, "#fff"],
    ]);
    const up = paint(
      plainEdit({ type: "gradient", from: "#000", to: "#fff", angle: 0 }),
      sources(),
      still()
    );
    // 0deg: bottom to top.
    expect(
      (callsNamed(up, "createLinearGradient")[0].args as number[]).map((n) =>
        Math.round(n)
      )
    ).toEqual([640, 720, 640, 0]);
  });

  test("a blurred image is drawn past the edges so the blur has no border", () => {
    const calls = paint(
      plainEdit({ type: "image", path: "bg.png", blur: 2 }),
      sources({
        backgroundImage: BACKGROUND_IMAGE,
        backgroundWidth: 1280,
        backgroundHeight: 720,
      }),
      still()
    );
    // 2 percent of the shorter side: 14.4 px of blur, 28.8 px of bleed.
    expect(
      calls.filter((call) => call.name === "set:filter").map((c) => c.args[0])
    ).toEqual(["blur(14.4px)"]);
    const [draw] = drawsOf(calls, BACKGROUND_IMAGE) as number[][];
    const bleed = 28.8;
    expect(draw.slice(4).map((n) => Math.round(n * 10) / 10)).toEqual([
      -bleed,
      -bleed,
      WIDTH + bleed * 2,
      HEIGHT + bleed * 2,
    ]);
  });

  test("an image that has not loaded leaves the black fill", () => {
    const calls = paint(
      plainEdit({ type: "image", path: "bg.png", blur: 0 }),
      sources(),
      still()
    );
    expect(drawsOf(calls, BACKGROUND_IMAGE)).toEqual([]);
    expect(calls.some((call) => call.name === "set:filter")).toBe(false);
  });
});

describe("camera bubble", () => {
  const cameraEdit = (mirror: boolean): VideoEdit => {
    const edit = plainEdit();
    edit.camera = {
      ...edit.camera,
      show: true,
      shape: "circle",
      size: 0.25,
      corner: "bottom-right",
      mirror,
    };
    return edit;
  };
  const cameraSources = sources({
    camera: CAMERA,
    cameraWidth: 640,
    cameraHeight: 480,
  });

  test("the camera is cropped to a square in its corner", () => {
    const edit = cameraEdit(false);
    const calls = paint(edit, cameraSources, still());
    const layout = layoutFrame(edit.frame, WIDTH, HEIGHT, 1920, 1080);
    const rect = cameraRect(layout, edit.camera, view());
    expect(rect).not.toBeNull();
    // 25 percent of 720 is 180 px, 3.5 percent margin is 25.2 px.
    expect(rect?.width).toBe(180);
    expect(rect?.x).toBeCloseTo(WIDTH - 25.2 - 180, 9);
    // A 4:3 picture loses its sides: 480 x 480 from x = 80.
    expect(drawsOf(calls, CAMERA)).toEqual([
      [80, 0, 480, 480, rect?.x, rect?.y, 180, 180],
    ]);
    expect(callsNamed(calls, "scale")).toEqual([]);
  });

  test("a mirrored camera is flipped around its own centre", () => {
    const edit = cameraEdit(true);
    const calls = paint(edit, cameraSources, still());
    const layout = layoutFrame(edit.frame, WIDTH, HEIGHT, 1920, 1080);
    const rect = cameraRect(layout, edit.camera, view());
    const translate = callsNamed(calls, "translate").at(-1)?.args as number[];
    expect(translate[0]).toBeCloseTo((rect?.x ?? 0) * 2 + 180, 9);
    expect(translate[1]).toBe(0);
    expect(callsNamed(calls, "scale").map((c) => c.args)).toEqual([[-1, 1]]);
  });

  test("a hidden camera or one without a picture is not drawn", () => {
    expect(
      drawsOf(paint(cameraEdit(false), sources(), still()), CAMERA)
    ).toEqual([]);
    const hidden = cameraEdit(false);
    hidden.camera.show = false;
    expect(drawsOf(paint(hidden, cameraSources, still()), CAMERA)).toEqual([]);
  });

  test("the bubble shrinks while zoomed in", () => {
    const edit = cameraEdit(false);
    edit.camera.scaleDuringZoom = 0.5;
    const layout = layoutFrame(edit.frame, WIDTH, HEIGHT, 1920, 1080);
    expect(cameraRect(layout, edit.camera, view({ amount: 1 }))?.width).toBe(
      90
    );
    expect(cameraRect(layout, edit.camera, view({ amount: 0.5 }))?.width).toBe(
      135
    );
  });

  test("a custom position centres the bubble on that point", () => {
    const edit = cameraEdit(false);
    edit.camera.position = { x: 0.5, y: 0.5 };
    const layout = layoutFrame(edit.frame, WIDTH, HEIGHT, 1920, 1080);
    expect(cameraRect(layout, edit.camera, view())).toEqual({
      x: 640 - 90,
      y: 360 - 90,
      width: 180,
      height: 180,
    });
  });
});

describe("cursor and click rings", () => {
  test("the cursor is drawn at its output point with its opacity and press scale", () => {
    const edit = plainEdit();
    const state: FrameState = {
      view: view({ scale: 2, cx: 0.5, cy: 0.5 }),
      cursor: { x: 0.6, y: 0.4, opacity: 0.6, scale: 0.88 },
      rings: [],
    };
    const calls = paint(edit, sources(), state);
    const layout = layoutFrame(edit.frame, WIDTH, HEIGHT, 1920, 1080);
    const tip = recordingToOutput(layout, state.view, 0.6, 0.4);
    // Zoomed 2x around the centre: 0.1 right of centre lands 0.2 right.
    expect(tip.x).toBeCloseTo(0.7 * WIDTH, 9);
    expect(tip.y).toBeCloseTo(0.3 * HEIGHT, 9);
    const translate = callsNamed(calls, "translate").at(-1)?.args as number[];
    expect(translate[0]).toBeCloseTo(tip.x, 9);
    expect(translate[1]).toBeCloseTo(tip.y, 9);
    expect(callsNamed(calls, "scale").map((c) => c.args)).toEqual([
      [0.88, 0.88],
    ]);
    expect(
      calls
        .filter((call) => call.name === "set:globalAlpha")
        .map((c) => c.args[0])
    ).toContain(0.6);
  });

  test("an invisible cursor is not drawn", () => {
    const calls = paint(plainEdit(), sources(), {
      view: view(),
      cursor: { x: 0.5, y: 0.5, opacity: 0, scale: 1 },
      rings: [],
    });
    expect(callsNamed(calls, "translate")).toEqual([]);
    expect(callsNamed(calls, "lineTo")).toEqual([]);
  });

  test("the arrow is an outline of seven points, the circle style is one arc", () => {
    const arrow = paint(plainEdit(), sources(), {
      view: view(),
      cursor: { x: 0.5, y: 0.5, opacity: 1, scale: 1 },
      rings: [],
    });
    expect(callsNamed(arrow, "lineTo")).toHaveLength(6);
    expect(callsNamed(arrow, "arc")).toHaveLength(0);
    const edit = plainEdit();
    edit.cursor.style = "circle";
    const circle = paint(edit, sources(), {
      view: view(),
      cursor: { x: 0.5, y: 0.5, opacity: 1, scale: 1 },
      rings: [],
    });
    expect(callsNamed(circle, "arc")).toHaveLength(1);
    expect(callsNamed(circle, "lineTo")).toHaveLength(0);
  });

  test("each click ring is one arc that grows and fades", () => {
    const calls = paint(plainEdit(), sources(), {
      view: view(),
      cursor: null,
      rings: [
        { x: 0.5, y: 0.5, progress: 0 },
        { x: 0.5, y: 0.5, progress: 1 },
      ],
    });
    const arcs = callsNamed(calls, "arc").map((c) => c.args as number[]);
    expect(arcs).toHaveLength(2);
    expect(arcs[0][0]).toBeCloseTo(WIDTH / 2, 9);
    // The radius grows from 0.35 to 1.5 cursor heights.
    expect(arcs[1][2] / arcs[0][2]).toBeCloseTo(1.5 / 0.35, 9);
    const strokes = calls
      .filter((call) => call.name === "set:strokeStyle")
      .map((c) => c.args[0]);
    expect(strokes).toEqual([
      "rgba(255, 255, 255, 0.75)",
      "rgba(255, 255, 255, 0)",
    ]);
  });
});
