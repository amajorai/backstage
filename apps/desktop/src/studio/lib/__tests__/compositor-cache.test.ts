import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import {
  type Canvas2D,
  drawFrame,
  type FrameSources,
  frameStateAt,
  layoutFrame,
} from "@/studio/lib/compositor";
import {
  type BackgroundStyle,
  createDefaultEdit,
  type VideoEdit,
} from "@/studio/types";

// The background and the shadow are painted once and copied afterwards. These
// tests watch the calls on a recording context: there is no canvas in the
// test runtime, and the point is WHICH context does the expensive work.

interface Call {
  name: string;
  args: unknown[];
}

interface Recorder {
  context: Canvas2D;
  calls: Call[];
}

const createRecorder = (): Recorder => {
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
          return () => ({ addColorStop: () => undefined });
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

/** Stands in for `OffscreenCanvas`: counts what the compositor creates. */
class FakeLayerCanvas {
  static created: FakeLayerCanvas[] = [];
  readonly recorder = createRecorder();
  width: number;
  height: number;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    FakeLayerCanvas.created.push(this);
  }

  getContext(): Canvas2D {
    return this.recorder.context;
  }
}

const globals = globalThis as unknown as { OffscreenCanvas?: unknown };
const realOffscreenCanvas = globals.OffscreenCanvas;

beforeAll(() => {
  globals.OffscreenCanvas = FakeLayerCanvas;
});

afterAll(() => {
  globals.OffscreenCanvas = realOffscreenCanvas;
});

beforeEach(() => {
  FakeLayerCanvas.created = [];
});

const WIDTH = 1280;
const HEIGHT = 720;
const sources: FrameSources = {
  display: null,
  displayWidth: 1920,
  displayHeight: 1080,
};

// One object, as in the editor: a setting that did not change keeps its
// identity from one edit to the next.
const BACKGROUND: BackgroundStyle = { type: "color", color: "#224466" };

const framedEdit = (shadow: number): VideoEdit => {
  const edit = createDefaultEdit(10_000);
  return {
    ...edit,
    frame: { ...edit.frame, background: BACKGROUND, padding: 0.08, shadow },
  };
};

/** Paints one frame and returns the calls it made on the main context. */
const paint = (
  recorder: Recorder,
  edit: VideoEdit,
  width = WIDTH,
  height = HEIGHT
): Call[] => {
  const before = recorder.calls.length;
  const layout = layoutFrame(edit.frame, width, height, 1920, 1080);
  drawFrame(
    recorder.context,
    layout,
    edit,
    sources,
    frameStateAt(edit, null, 1000)
  );
  return recorder.calls.slice(before);
};

const names = (calls: Call[]): string[] => calls.map((call) => call.name);
const paintsShadow = (calls: Call[]): boolean =>
  names(calls).includes("set:shadowBlur");

describe("static layer cache", () => {
  test("the first frame is painted directly, the second builds the layer", () => {
    const main = createRecorder();
    const edit = framedEdit(0.6);

    const first = paint(main, edit);
    expect(paintsShadow(first)).toBe(true);
    expect(FakeLayerCanvas.created).toHaveLength(0);

    const second = paint(main, edit);
    expect(FakeLayerCanvas.created).toHaveLength(1);
    const layer = FakeLayerCanvas.created[0];
    expect(layer?.width).toBe(WIDTH);
    expect(layer?.height).toBe(HEIGHT);
    expect(paintsShadow(layer?.recorder.calls ?? [])).toBe(true);
    expect(paintsShadow(second)).toBe(false);
    const copy = second.find((call) => call.name === "drawImage");
    expect(copy?.args).toEqual([layer, 0, 0]);
  });

  test("later frames only copy the layer", () => {
    const main = createRecorder();
    const edit = framedEdit(0.6);
    paint(main, edit);
    paint(main, edit);
    const layer = FakeLayerCanvas.created[0];
    const layerCalls = layer?.recorder.calls.length;

    for (let frame = 0; frame < 5; frame++) {
      const calls = paint(main, edit);
      expect(paintsShadow(calls)).toBe(false);
      expect(calls.find((call) => call.name === "drawImage")?.args).toEqual([
        layer,
        0,
        0,
      ]);
    }
    expect(FakeLayerCanvas.created).toHaveLength(1);
    expect(layer?.recorder.calls.length).toBe(layerCalls);
  });

  test("a setting that changes every frame is painted directly each time", () => {
    const main = createRecorder();
    paint(main, framedEdit(0.6));
    paint(main, framedEdit(0.6));
    expect(FakeLayerCanvas.created).toHaveLength(1);
    const layerCalls = FakeLayerCanvas.created[0]?.recorder.calls.length;

    // A slider drag: a new shadow value on every frame.
    for (const shadow of [0.5, 0.4, 0.3, 0.2]) {
      const calls = paint(main, framedEdit(shadow));
      expect(paintsShadow(calls)).toBe(true);
    }
    expect(FakeLayerCanvas.created[0]?.recorder.calls.length).toBe(layerCalls);
  });

  test("once the setting rests, the layer is rebuilt in the same canvas", () => {
    const main = createRecorder();
    const before = framedEdit(0.6);
    paint(main, before);
    paint(main, before);

    const after = framedEdit(0.2);
    expect(paintsShadow(paint(main, after))).toBe(true);
    expect(paintsShadow(paint(main, after))).toBe(false);
    expect(paintsShadow(paint(main, after))).toBe(false);
    expect(FakeLayerCanvas.created).toHaveLength(1);
  });

  test("another output size gets a layer of that size", () => {
    const main = createRecorder();
    const edit = framedEdit(0.6);
    paint(main, edit);
    paint(main, edit);
    paint(main, edit, 1920, 1080);
    paint(main, edit, 1920, 1080);
    expect(FakeLayerCanvas.created).toHaveLength(2);
    expect(FakeLayerCanvas.created[1]?.width).toBe(1920);
    expect(FakeLayerCanvas.created[1]?.height).toBe(1080);
  });

  test("each context has its own layer", () => {
    const preview = createRecorder();
    const exporter = createRecorder();
    const edit = framedEdit(0.6);
    paint(preview, edit);
    paint(preview, edit);
    // The exporter's first frame must not use the preview's layer.
    expect(paintsShadow(paint(exporter, edit))).toBe(true);
    paint(exporter, edit);
    expect(FakeLayerCanvas.created).toHaveLength(2);
  });

  test("nothing is cached when the layer is cheap to paint", () => {
    const main = createRecorder();
    const flat = framedEdit(0);
    const none: VideoEdit = {
      ...flat,
      frame: { ...flat.frame, background: { type: "none" }, shadow: 0.6 },
    };
    for (const edit of [flat, flat, flat, none, none, none]) {
      paint(main, edit);
    }
    expect(FakeLayerCanvas.created).toHaveLength(0);
  });
});
