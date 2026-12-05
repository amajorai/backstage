import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import {
  FakeVideo,
  installFakeVideos,
} from "@/studio/lib/__tests__/fake-video";
import type { ExportProgressInfo } from "@/studio/lib/export";
import type { ExportSettings } from "@/studio/lib/export-plan";
import { createDefaultEdit, type RecordingProject } from "@/studio/types";

// bun's module mocks last for the whole run, and other test files replace
// `invoke` (and `join`) without passing calls on to Tauri's IPC. These two
// mocks do exactly what the real functions do, so the IPC fake below gets the
// calls whichever file ran before this one.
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

const { ExportCancelledError, exportProject } = await import(
  "@/studio/lib/export"
);

// The whole export loop with the browser and Tauri replaced by in-memory
// fakes: Tauri's IPC (window.__TAURI_INTERNALS__), an OffscreenCanvas whose
// 2D context records what is drawn, and <video> elements that answer seeks on
// a microtask. Without WebCodecs the export takes its JPEG path, and each
// "JPEG" holds the frame numbers of the videos drawn into it, so the test can
// check which source frame went into which output frame.

const FPS = 30;
const NO_CAMERA = 255;

const globals = globalThis as Record<string, unknown>;
const SAVED_KEYS = ["window", "document", "OffscreenCanvas"];
const saved: Record<string, unknown> = {};

interface Call {
  command: string;
  args: unknown;
  options: unknown;
}

let calls: Call[] = [];
let failWriteAt = -1;
let draws: unknown[] = [];
let texts: string[] = [];
/** Aborted while `studio_export_finish` waits, like a click on Cancel then. */
let abortDuringFinish: AbortController | null = null;
/** Rejects the waiting finish the way Rust does when the job is cancelled. */
let rejectFinish: ((reason: string) => void) | null = null;

let videos: FakeVideo[] = [];

/** The source frame a video shows (the reader seeks to its middle). */
const frameShown = (video: FakeVideo): number =>
  Math.floor(video.currentTime * FPS);

const noop = (): undefined => undefined;

const makeContext = (canvas: FakeCanvas): CanvasRenderingContext2D => {
  const target: Record<string | symbol, unknown> = {
    canvas,
    drawImage: (image: unknown) => {
      draws.push(image);
    },
    measureText: () => ({ width: 10 }),
    fillText: (text: string) => {
      texts.push(text);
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
    const drawn = draws.filter(
      (image): image is FakeVideo => image instanceof FakeVideo
    );
    draws = [];
    const display = drawn.find((video) => video.src.includes("display"));
    const camera = drawn.find((video) => video.src.includes("camera"));
    const bytes = new Uint8Array([
      display ? frameShown(display) : NO_CAMERA,
      camera ? frameShown(camera) : NO_CAMERA,
    ]);
    return Promise.resolve(new Blob([bytes]));
  }
}

const invoke = (command: string, args: unknown, options: unknown) => {
  calls.push({ command, args, options });
  if (command === "plugin:path|join") {
    const { paths } = args as { paths: string[] };
    return Promise.resolve(paths.join("/"));
  }
  if (command === "studio_export_start") {
    return Promise.resolve("job-7");
  }
  if (command === "studio_export_write") {
    const index = calls.filter((c) => c.command === command).length - 1;
    if (index === failWriteAt) {
      return Promise.reject(new Error("ffmpeg pipe closed"));
    }
  }
  if (command === "studio_export_finish" && abortDuringFinish) {
    const controller = abortDuringFinish;
    queueMicrotask(() => controller.abort());
    return new Promise((_, reject) => {
      rejectFinish = reject;
    });
  }
  if (command === "studio_export_cancel") {
    rejectFinish?.("The export was cancelled.");
    rejectFinish = null;
  }
  return Promise.resolve(undefined);
};

beforeEach(() => {
  for (const key of SAVED_KEYS) {
    saved[key] = globals[key];
  }
  calls = [];
  draws = [];
  texts = [];
  failWriteAt = -1;
  abortDuringFinish = null;
  rejectFinish = null;
  globals.window = {
    __TAURI_INTERNALS__: {
      invoke,
      convertFileSrc: (path: string) => `asset://localhost/${path}`,
    },
  };
  videos = installFakeVideos();
  globals.OffscreenCanvas = FakeCanvas;
});

afterEach(() => {
  for (const key of SAVED_KEYS) {
    globals[key] = saved[key];
  }
});

/**
 * Two clips: 0 to 1000 ms at normal speed, then 1500 to 2000 ms at double
 * speed, so the output is 1250 ms (38 frames at 30 fps). The camera starts
 * 500 ms into the recording and lasts one second.
 */
const project = (): RecordingProject => {
  const edit = createDefaultEdit(2000);
  edit.clips = [
    { id: "a", sourceStart: 0, sourceEnd: 1000, speed: 1 },
    { id: "b", sourceStart: 1500, sourceEnd: 2000, speed: 2 },
  ];
  return {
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
        fps: FPS,
        durationMs: 2000,
        offsetMs: 0,
      },
      camera: {
        path: "camera.mp4",
        width: 1280,
        height: 720,
        fps: FPS,
        durationMs: 1000,
        offsetMs: 500,
      },
      microphone: { path: "mic.m4a", durationMs: 2000, offsetMs: 0 },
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

const writes = (): Uint8Array[] =>
  calls
    .filter((call) => call.command === "studio_export_write")
    .map((call) => call.args as Uint8Array);

const commands = (): string[] =>
  calls
    .map((call) => call.command)
    .filter((command) => command.startsWith("studio_"));

describe("export", () => {
  test("writes one frame per output frame, each from the right source frame", async () => {
    const plan = await exportProject({
      project: project(),
      projectDir: "/rec/p",
      cursorTrack: null,
      watermark: false,
      settings,
    });
    expect(plan.totalFrames).toBe(38);
    const frames = writes();
    expect(frames).toHaveLength(38);
    const display = frames.map((bytes) => bytes[0]);
    // First clip: output frame i shows source frame i.
    expect(display.slice(0, 30)).toEqual(
      Array.from({ length: 30 }, (_, i) => i)
    );
    // Second clip starts at source 1500 ms (frame 45) at double speed.
    expect(display.slice(30)).toEqual([45, 47, 49, 51, 53, 55, 57, 59]);
    for (const call of calls.filter(
      (c) => c.command === "studio_export_write"
    )) {
      expect(call.options).toEqual({ headers: { "x-job-id": "job-7" } });
    }
    expect(commands().at(0)).toBe("studio_export_start");
    expect(commands().at(-1)).toBe("studio_export_finish");
    expect(commands()).not.toContain("studio_export_cancel");
  });

  test("a free export burns the badge into every frame, a licensed one never", async () => {
    await exportProject({
      project: project(),
      projectDir: "/rec/p",
      cursorTrack: null,
      watermark: true,
      settings,
    });
    const badges = texts.filter((text) => text === "Made with Backstage");
    expect(badges).toHaveLength(38);
    texts = [];
    await exportProject({
      project: project(),
      projectDir: "/rec/p",
      cursorTrack: null,
      watermark: false,
      settings,
    });
    expect(texts).not.toContain("Made with Backstage");
  });

  test("the camera is drawn only while it has a picture", async () => {
    await exportProject({
      project: project(),
      projectDir: "/rec/p",
      cursorTrack: null,
      watermark: false,
      settings,
    });
    const camera = writes().map((bytes) => bytes[1]);
    // Output frames 15 to 30 are source 500 to 1500 ms, the camera's span.
    const drawn = camera
      .map((frame, index) => (frame === NO_CAMERA ? -1 : index))
      .filter((index) => index >= 0);
    expect(drawn).toEqual(Array.from({ length: 16 }, (_, i) => i + 15));
    // Camera media time is source time minus its offset.
    expect(camera[15]).toBe(0);
    expect(camera[29]).toBe(14);
    expect(camera[30]).toBe(29);
  });

  test("a hidden camera is never opened", async () => {
    const hidden = project();
    hidden.edit.camera.show = false;
    await exportProject({
      project: hidden,
      projectDir: "/rec/p",
      cursorTrack: null,
      watermark: false,
      settings,
    });
    // Only the screen recording was opened (and released at the end).
    expect(videos).toHaveLength(1);
    expect(videos[0].released).toBe(true);
    expect(writes().every((bytes) => bytes[1] === NO_CAMERA)).toBe(true);
  });

  test("the job gets the plan, the JPEG input and file system audio paths", async () => {
    const withAbsolute = project();
    withAbsolute.sources.systemAudio = {
      path: "D:/elsewhere/system.m4a",
      durationMs: 2000,
      offsetMs: 0,
    };
    await exportProject({
      project: withAbsolute,
      projectDir: "/rec/p/",
      cursorTrack: null,
      watermark: false,
      settings,
    });
    const start = calls.find((call) => call.command === "studio_export_start");
    const { options } = start?.args as {
      options: {
        outputPath: string;
        videoInput: string;
        width: number;
        height: number;
        fps: number;
        durationMs: number;
        audio: { path: string }[];
      };
    };
    expect(options).toMatchObject({
      outputPath: "C:/out/demo.mp4",
      videoInput: "mjpeg",
      width: 1280,
      height: 720,
      fps: FPS,
      durationMs: 1250,
    });
    const paths = new Set(options.audio.map((segment) => segment.path));
    // A relative name is joined to the folder without a doubled slash; an
    // absolute path is kept as it is.
    expect([...paths].sort()).toEqual([
      "/rec/p/mic.m4a",
      "D:/elsewhere/system.m4a",
    ]);
  });

  test("progress goes preparing, every rendered frame, then finishing", async () => {
    const progress: ExportProgressInfo[] = [];
    await exportProject({
      project: project(),
      projectDir: "/rec/p",
      cursorTrack: null,
      watermark: false,
      settings,
      onProgress: (info) => progress.push(info),
    });
    expect(progress[0]).toEqual({
      frame: 0,
      totalFrames: 38,
      stage: "preparing",
    });
    const rendering = progress.filter((info) => info.stage === "rendering");
    expect(rendering.map((info) => info.frame)).toEqual(
      Array.from({ length: 38 }, (_, i) => i + 1)
    );
    expect(progress.at(-1)).toEqual({
      frame: 38,
      totalFrames: 38,
      stage: "finishing",
    });
  });

  test("an abort in the middle cancels the job and frees the videos", async () => {
    const controller = new AbortController();
    const run = exportProject({
      project: project(),
      projectDir: "/rec/p",
      cursorTrack: null,
      watermark: false,
      settings,
      signal: controller.signal,
      onProgress: (info) => {
        if (info.stage === "rendering" && info.frame === 5) {
          controller.abort();
        }
      },
    });
    await expect(run).rejects.toBeInstanceOf(ExportCancelledError);
    expect(commands()).toContain("studio_export_cancel");
    expect(commands()).not.toContain("studio_export_finish");
    const cancel = calls.find((c) => c.command === "studio_export_cancel");
    expect(cancel?.args).toEqual({ jobId: "job-7" });
    expect(writes().length).toBeLessThanOrEqual(5);
    expect(videos.length).toBeGreaterThan(0);
    expect(videos.every((video) => video.released)).toBe(true);
  });

  test("an abort while ffmpeg finishes the file cancels the job", async () => {
    const controller = new AbortController();
    abortDuringFinish = controller;
    await expect(
      exportProject({
        project: project(),
        projectDir: "/rec/p",
        cursorTrack: null,
        watermark: false,
        settings,
        signal: controller.signal,
      })
    ).rejects.toBeInstanceOf(ExportCancelledError);
    const cancel = calls.find((c) => c.command === "studio_export_cancel");
    expect(cancel?.args).toEqual({ jobId: "job-7" });
    expect(commands().indexOf("studio_export_finish")).toBeLessThan(
      commands().indexOf("studio_export_cancel")
    );
    expect(videos.every((video) => video.released)).toBe(true);
  });

  test("an export aborted before it starts asks Rust for nothing", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      exportProject({
        project: project(),
        projectDir: "/rec/p",
        cursorTrack: null,
        watermark: false,
        settings,
        signal: controller.signal,
      })
    ).rejects.toBeInstanceOf(ExportCancelledError);
    expect(commands()).toEqual([]);
    expect(videos).toEqual([]);
  });

  test("a failed write stops the export with that error and cancels the job", async () => {
    failWriteAt = 2;
    await expect(
      exportProject({
        project: project(),
        projectDir: "/rec/p",
        cursorTrack: null,
        watermark: false,
        settings,
      })
    ).rejects.toThrow("ffmpeg pipe closed");
    expect(commands()).toContain("studio_export_cancel");
    expect(commands()).not.toContain("studio_export_finish");
    // Writes after the failure are dropped, not sent.
    expect(writes()).toHaveLength(3);
    expect(videos.every((video) => video.released)).toBe(true);
  });
});
