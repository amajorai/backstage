import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { installFakeVideos } from "@/studio/lib/__tests__/fake-video";
import type { ExportSettings } from "@/studio/lib/export-plan";
import { BUILT_IN_TITLES } from "@/studio/presets/built-in-titles";
import { titleFromStyle } from "@/studio/presets/title-style";
import {
  createDefaultEdit,
  type RecordingProject,
  type TextItem,
} from "@/studio/types";

// Titles go through the real export loop (`exportProject`) with the browser
// and Tauri replaced by in-memory fakes, as in export.test.ts: the 2D context
// records the text it fills, and each written "JPEG" lists the text drawn
// into that frame, so the test sees which output frames carry the title.

interface TauriInternals {
  invoke: (
    command: string,
    args: unknown,
    options: unknown
  ) => Promise<unknown>;
}
const internals = (): TauriInternals =>
  (
    (globalThis as Record<string, unknown>).window as {
      __TAURI_INTERNALS__: TauriInternals;
    }
  ).__TAURI_INTERNALS__;
const realCore = await import("@tauri-apps/api/core");
const realPath = await import("@tauri-apps/api/path");
mock.module("@tauri-apps/api/core", () => ({
  ...realCore,
  invoke: (command: string, args: unknown = {}, options?: unknown) =>
    internals().invoke(command, args, options),
}));
mock.module("@tauri-apps/api/path", () => ({
  ...realPath,
  join: (...paths: string[]) =>
    internals().invoke("plugin:path|join", { paths }, undefined),
}));

const { exportProject } = await import("@/studio/lib/export");

const FPS = 30;
const globals = globalThis as Record<string, unknown>;
const SAVED_KEYS = ["window", "document", "OffscreenCanvas"];
const saved: Record<string, unknown> = {};

/** Text filled since the last frame was encoded. */
let pending: string[] = [];
/** Text filled into each written frame, in order. */
let frames: string[][] = [];

const noop = (): undefined => undefined;

const makeContext = (canvas: FakeCanvas): CanvasRenderingContext2D => {
  const target: Record<string | symbol, unknown> = {
    canvas,
    measureText: (text: string) => ({ width: text.length * 10 }),
    fillText: (text: string) => {
      pending.push(text);
    },
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    createPattern: () => ({ setTransform: noop }),
  };
  return new Proxy(target, {
    get: (object, key) => (key in object ? object[key] : noop),
    set: (object, key, value) => {
      object[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
};

class FakeCanvas {
  readonly width: number;
  readonly height: number;
  private context: CanvasRenderingContext2D | null = null;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }

  getContext(): CanvasRenderingContext2D {
    this.context ??= makeContext(this);
    return this.context;
  }

  convertToBlob(): Promise<Blob> {
    frames.push(pending);
    pending = [];
    return Promise.resolve(new Blob([new Uint8Array([frames.length])]));
  }
}

const invoke = (command: string, args: unknown) => {
  if (command === "plugin:path|join") {
    return Promise.resolve((args as { paths: string[] }).paths.join("/"));
  }
  if (command === "studio_export_start") {
    return Promise.resolve("job-1");
  }
  return Promise.resolve(undefined);
};

beforeEach(() => {
  for (const key of SAVED_KEYS) {
    saved[key] = globals[key];
  }
  pending = [];
  frames = [];
  globals.window = {
    __TAURI_INTERNALS__: {
      invoke,
      convertFileSrc: (path: string) => `asset://localhost/${path}`,
    },
  };
  installFakeVideos();
  globals.OffscreenCanvas = FakeCanvas;
});

afterEach(() => {
  for (const key of SAVED_KEYS) {
    globals[key] = saved[key];
  }
});

const lookOf = (id: string) => {
  const found = BUILT_IN_TITLES.find((title) => title.id === id);
  if (!found) {
    throw new Error(`no built-in title ${id}`);
  }
  return found.look;
};

/** A one-second recording with a lower third from 500 to 1500 ms. */
const project = (hidden = false): RecordingProject => {
  const edit = createDefaultEdit(1000);
  const title: TextItem = titleFromStyle(
    lookOf("lower-third"),
    "title-1",
    500,
    1000
  );
  title.text = { ...title.text, content: "Ada Lovelace\nEngineer" };
  title.animationIn = undefined;
  title.animationOut = undefined;
  edit.tracks = [{ id: "titles", kind: "overlay", hidden, items: [title] }];
  return {
    schemaVersion: 1,
    id: "p",
    name: "Demo",
    createdAt: "2026-12-11T00:00:00Z",
    updatedAt: "2026-12-11T00:00:00Z",
    kind: "recording",
    sources: {
      display: {
        path: "display.mp4",
        width: 1920,
        height: 1080,
        fps: FPS,
        durationMs: 1000,
        offsetMs: 0,
      },
    },
    edit,
  };
};

const settings: ExportSettings = {
  outputPath: "C:/out/demo.mp4",
  format: "mp4",
  height: 720,
  fps: FPS,
  quality: "standard",
};

const framesWith = (text: string): number[] =>
  frames
    .map((drawn, index) => (drawn.includes(text) ? index : -1))
    .filter((index) => index >= 0);

describe("export with titles", () => {
  test("the title is drawn into exactly the frames it spans", async () => {
    const plan = await exportProject({
      project: project(),
      projectDir: "/rec/p",
      cursorTrack: null,
      watermark: false,
      settings,
    });
    // The title runs past the recording, so the video is 1.5 s long.
    expect(plan.durationMs).toBe(1500);
    expect(frames).toHaveLength(45);
    const span = Array.from({ length: 30 }, (_, i) => i + 15);
    expect(framesWith("Ada Lovelace")).toEqual(span);
    expect(framesWith("Engineer")).toEqual(span);
  });

  test("a hidden title lane leaves the title out of the export", async () => {
    await exportProject({
      project: project(true),
      projectDir: "/rec/p",
      cursorTrack: null,
      watermark: false,
      settings,
    });
    expect(frames.length).toBeGreaterThan(0);
    expect(framesWith("Ada Lovelace")).toEqual([]);
    expect(framesWith("Engineer")).toEqual([]);
  });
});
