import { describe, expect, test } from "bun:test";
import {
  frameStateAt,
  layoutFrame,
  recordingToOutput,
  resolveOutputSize,
} from "@/studio/lib/compositor";
import { createCursorSampler } from "@/studio/lib/cursor";
import {
  generateAutoZooms,
  IDENTITY_VIEW,
  normalizeZooms,
  replaceAutoZooms,
  viewAt,
} from "@/studio/lib/zoom";
import {
  type CursorClick,
  type CursorTrackFile,
  createDefaultEdit,
  DEFAULT_FRAME_STYLE,
  DEFAULT_ZOOM_SETTINGS,
  migrateStudioProject,
  STUDIO_PROJECT_SCHEMA_VERSION,
  UnsupportedSchemaError,
  type ZoomSegment,
} from "@/studio/types";

// Pointer moves left to right over 10 s along the middle, with a click at 2 s.
const track: CursorTrackFile = {
  schemaVersion: 1,
  moves: [
    [0, 0, 0.5],
    [10_000, 1, 0.5],
  ],
  clicks: [
    [2000, 0.2, 0.5, "left", 1],
    [2100, 0.21, 0.5, "left", 0],
    [5000, 0.5, 0.5, "right", 1],
    [5050, 0.5, 0.5, "right", 0],
  ],
};

const press = (t: number, x = 0.5, y = 0.5): CursorClick => ({
  t,
  x,
  y,
  button: "left",
});

let nextId = 0;
const createId = (): string => {
  nextId += 1;
  return `zoom-${nextId}`;
};

describe("cursor sampler", () => {
  const sampler = createCursorSampler(track, 10_000);

  test("raw position is linear between samples and clamps at the ends", () => {
    expect(sampler.raw(5000).x).toBeCloseTo(0.5, 5);
    expect(sampler.raw(-100).x).toBe(0);
    expect(sampler.raw(99_999).x).toBe(1);
  });

  test("smoothing a straight line keeps the position (no lag)", () => {
    for (const windowMs of [50, 280, 1000]) {
      expect(sampler.smooth(5000, windowMs).x).toBeCloseTo(0.5, 2);
      expect(sampler.smooth(5000, windowMs).y).toBeCloseTo(0.5, 5);
    }
  });

  test("smoothing removes a spike", () => {
    const jitter = createCursorSampler(
      {
        schemaVersion: 1,
        moves: [
          [0, 0.5, 0.5],
          [990, 0.5, 0.5],
          [1000, 0.9, 0.5],
          [1010, 0.5, 0.5],
          [2000, 0.5, 0.5],
        ],
        clicks: [],
      },
      2000
    );
    expect(jitter.raw(1000).x).toBeCloseTo(0.9, 5);
    expect(jitter.smooth(1000, 400).x).toBeLessThan(0.53);
  });

  test("presses, holds and nearest press", () => {
    expect(sampler.presses).toHaveLength(2);
    expect(sampler.pressesBetween(1900, 2001).map((p) => p.t)).toEqual([2000]);
    expect(sampler.pressesBetween(2001, 4000)).toEqual([]);
    expect(sampler.nearestPress(2600)?.t).toBe(2000);
    expect(sampler.nearestPress(4900)?.t).toBe(5000);
    expect(sampler.isPressed(2050)).toBe(true);
    expect(sampler.isPressed(2200)).toBe(false);
    // A right press is not a left hold.
    expect(sampler.isPressed(5020)).toBe(false);
  });

  test("idle time grows while the pointer rests", () => {
    const resting = createCursorSampler(
      {
        schemaVersion: 1,
        moves: [
          [0, 0.1, 0.1],
          [1000, 0.6, 0.6],
          [5000, 0.6, 0.6],
        ],
        clicks: [],
      },
      5000
    );
    expect(resting.idleFor(500)).toBeLessThan(20);
    expect(resting.idleFor(4000)).toBeGreaterThan(2900);
  });

  test("an empty track reports no data and the centre", () => {
    const empty = createCursorSampler(null, 1000);
    expect(empty.hasData).toBe(false);
    expect(empty.raw(10)).toEqual({ x: 0.5, y: 0.5 });
  });
});

describe("automatic zooms", () => {
  test("clicks close together share one zoom, far ones get their own", () => {
    const zooms = generateAutoZooms(
      [press(2000), press(3000), press(4000), press(20_000)],
      30_000,
      {},
      createId
    );
    expect(zooms).toHaveLength(2);
    expect(zooms[0].start).toBe(1500);
    expect(zooms[0].end).toBe(5800);
    expect(zooms[1].start).toBe(19_500);
    expect(zooms.every((z) => z.origin === "auto")).toBe(true);
  });

  test("zooms that would touch are joined", () => {
    // Groups end 5300 and start 5600: closer than the merge gap.
    const zooms = generateAutoZooms(
      [press(500), press(3500), press(6100)],
      30_000,
      { groupGapMs: 2000 },
      createId
    );
    expect(zooms).toHaveLength(1);
    expect(zooms[0].start).toBe(0);
    expect(zooms[0].end).toBe(7900);
  });

  test("right clicks and clicks outside the capture are ignored", () => {
    const zooms = generateAutoZooms(
      [
        { t: 1000, x: 0.5, y: 0.5, button: "right" },
        press(2000, 1.4, 0.5),
        press(3000, 0.5, -0.2),
      ],
      10_000,
      {},
      createId
    );
    expect(zooms).toEqual([]);
  });

  test("regenerating keeps manual zooms and drops overlapping automatic ones", () => {
    const manual: ZoomSegment = {
      id: "manual",
      start: 2000,
      end: 4000,
      scale: 3,
      focus: { mode: "fixed", x: 0.2, y: 0.2 },
      origin: "manual",
    };
    const oldAuto: ZoomSegment = {
      ...manual,
      id: "old",
      origin: "auto",
      start: 8000,
      end: 9000,
    };
    const generated = generateAutoZooms(
      [press(3000), press(15_000)],
      30_000,
      {},
      createId
    );
    const result = replaceAutoZooms([manual, oldAuto], generated, 30_000);
    expect(result.map((z) => z.origin)).toEqual(["manual", "auto"]);
    expect(result[0].id).toBe("manual");
    expect(result[1].start).toBe(14_500);
  });

  test("normalize removes overlaps and slivers", () => {
    const base: ZoomSegment = {
      id: "a",
      start: 0,
      end: 2000,
      scale: 9,
      focus: { mode: "cursor" },
      origin: "manual",
    };
    const result = normalizeZooms(
      [
        { ...base, id: "b", start: 1500, end: 3000 },
        base,
        { ...base, id: "c", start: 2900, end: 3100 },
      ],
      10_000
    );
    expect(result.map((z) => [z.id, z.start, z.end])).toEqual([
      ["a", 0, 2000],
      ["b", 2000, 3000],
    ]);
    expect(result[0].scale).toBe(5);
  });
});

describe("view", () => {
  const sampler = createCursorSampler(track, 10_000);
  const zoom: ZoomSegment = {
    id: "z",
    start: 1000,
    end: 4000,
    scale: 2,
    focus: { mode: "fixed", x: 0.9, y: 0.1 },
    origin: "manual",
  };

  test("outside a zoom the whole recording is shown", () => {
    expect(viewAt([zoom], DEFAULT_ZOOM_SETTINGS, sampler, 500)).toEqual(
      IDENTITY_VIEW
    );
    expect(
      viewAt(
        [zoom],
        { ...DEFAULT_ZOOM_SETTINGS, enabled: false },
        sampler,
        2000
      )
    ).toEqual(IDENTITY_VIEW);
  });

  test("fully zoomed in, the view sits on the focus but stops at the edge", () => {
    const view = viewAt([zoom], DEFAULT_ZOOM_SETTINGS, sampler, 2500);
    expect(view.scale).toBe(2);
    expect(view.amount).toBe(1);
    // Half of the recording is visible, so the centre cannot pass 0.75 / 0.25.
    expect(view.cx).toBeCloseTo(0.75, 6);
    expect(view.cy).toBeCloseTo(0.25, 6);
  });

  test("the visible part never leaves the recording while easing", () => {
    for (let t = 1000; t <= 4000; t += 10) {
      const view = viewAt([zoom], DEFAULT_ZOOM_SETTINGS, sampler, t);
      const half = 0.5 / view.scale;
      expect(view.cx - half).toBeGreaterThanOrEqual(-1e-9);
      expect(view.cx + half).toBeLessThanOrEqual(1 + 1e-9);
      expect(view.cy - half).toBeGreaterThanOrEqual(-1e-9);
      expect(view.cy + half).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  test("the view moves continuously (no jumps between frames)", () => {
    let previous = viewAt([zoom], DEFAULT_ZOOM_SETTINGS, sampler, 990);
    for (let t = 1000; t <= 4010; t += 8) {
      const view = viewAt([zoom], DEFAULT_ZOOM_SETTINGS, sampler, t);
      // The ease is steepest in the middle: 3 / 450 ms, so 0.053 per 8 ms.
      expect(Math.abs(view.scale - previous.scale)).toBeLessThan(0.06);
      expect(Math.abs(view.cx - previous.cx)).toBeLessThan(0.02);
      previous = view;
    }
  });

  test("a cursor zoom follows the pointer", () => {
    const follow: ZoomSegment = {
      ...zoom,
      focus: { mode: "cursor" },
      end: 9000,
    };
    const early = viewAt([follow], DEFAULT_ZOOM_SETTINGS, sampler, 3000);
    const late = viewAt([follow], DEFAULT_ZOOM_SETTINGS, sampler, 7000);
    expect(late.cx).toBeGreaterThan(early.cx);
    const locked = { ...DEFAULT_ZOOM_SETTINGS, followCursor: 0 };
    expect(viewAt([follow], locked, sampler, 3000).cx).toBeCloseTo(
      viewAt([follow], locked, sampler, 7000).cx,
      6
    );
  });
});

describe("frame", () => {
  test("output sizes are even and follow the aspect ratio", () => {
    expect(resolveOutputSize("16:9", 2560, 1440, 1080)).toEqual({
      width: 1920,
      height: 1080,
    });
    expect(resolveOutputSize("9:16", 2560, 1440, 1080)).toEqual({
      width: 1080,
      height: 1920,
    });
    expect(resolveOutputSize("auto", 1366, 768, 720)).toEqual({
      width: 1280,
      height: 720,
    });
  });

  test("the video keeps its aspect ratio inside the padding", () => {
    const layout = layoutFrame(DEFAULT_FRAME_STYLE, 1080, 1920, 1920, 1080);
    expect(layout.video.width / layout.video.height).toBeCloseTo(16 / 9, 5);
    expect(layout.video.x).toBeCloseTo(1080 * DEFAULT_FRAME_STYLE.padding, 5);
    expect(layout.video.y + layout.video.height / 2).toBeCloseTo(960, 5);
  });

  test("without a background the video fills the frame", () => {
    const layout = layoutFrame(
      { ...DEFAULT_FRAME_STYLE, background: { type: "none" } },
      1920,
      1080,
      1920,
      1080
    );
    expect(layout.video.x).toBeCloseTo(0, 6);
    expect(layout.video.y).toBeCloseTo(0, 6);
    expect(layout.video.width).toBeCloseTo(1920, 6);
    expect(layout.video.height).toBeCloseTo(1080, 6);
    expect(layout.radius).toBe(0);
  });

  test("a recording point maps to the output through the view", () => {
    const layout = layoutFrame(
      { ...DEFAULT_FRAME_STYLE, background: { type: "none" } },
      1000,
      500,
      1000,
      500
    );
    expect(recordingToOutput(layout, IDENTITY_VIEW, 0.25, 0.5)).toEqual({
      x: 250,
      y: 250,
    });
    const zoomed = { scale: 2, cx: 0.25, cy: 0.5, amount: 1 };
    expect(recordingToOutput(layout, zoomed, 0.25, 0.5)).toEqual({
      x: 500,
      y: 250,
    });
  });

  test("the cursor lands exactly on a click and shows a ring", () => {
    const sampler = createCursorSampler(track, 10_000);
    const edit = createDefaultEdit(10_000);
    const state = frameStateAt(edit, sampler, 2000);
    expect(state.cursor?.x).toBeCloseTo(0.2, 6);
    expect(state.cursor?.scale).toBeLessThan(1);
    expect(state.rings).toHaveLength(1);
    expect(state.rings[0].progress).toBe(0);
    expect(frameStateAt(edit, sampler, 4000).rings).toEqual([]);
    const hidden = { ...edit, cursor: { ...edit.cursor, show: false } };
    expect(frameStateAt(hidden, sampler, 2000).cursor).toBeNull();
  });
});

describe("project migration", () => {
  const stored = {
    schemaVersion: 1,
    id: "p",
    name: "Demo",
    createdAt: "2026-11-28T00:00:00Z",
    updatedAt: "2026-11-28T00:00:00Z",
    kind: "recording",
    sources: {
      display: {
        path: "display.mp4",
        width: 1920,
        height: 1080,
        fps: 60,
        durationMs: 8000,
        offsetMs: 0,
      },
    },
    edit: { frame: { padding: 0.2 }, futureField: 7 },
  };

  test("missing edit settings get their defaults, known ones are kept", () => {
    const project = migrateStudioProject(stored);
    expect(project.edit.frame.padding).toBe(0.2);
    expect(project.edit.frame.radius).toBe(DEFAULT_FRAME_STYLE.radius);
    expect(project.edit.clips).toHaveLength(1);
    expect(project.edit.clips[0].sourceEnd).toBe(8000);
    expect(project.edit.cursor.show).toBe(true);
    expect(
      (project.edit as unknown as { futureField: number }).futureField
    ).toBe(7);
  });

  test("a project from a newer app version is refused", () => {
    expect(() =>
      migrateStudioProject({
        ...stored,
        schemaVersion: STUDIO_PROJECT_SCHEMA_VERSION + 1,
      })
    ).toThrow(UnsupportedSchemaError);
    expect(() => migrateStudioProject({ name: "x" })).toThrow();
  });
});
