import { describe, expect, test } from "bun:test";
import type { RecordingResult } from "@/studio/lib/native";
import {
  buildRecordedProject,
  type FinishRecordingDeps,
  finishRecording,
} from "@/studio/recorder/finish-recording";
import {
  type CursorTrackFile,
  migrateStudioProject,
  type StudioProject,
  type VideoTrackSource,
} from "@/studio/types";

const RESULT: RecordingResult = {
  projectId: "p1",
  projectDir: "C:/rec/p1",
  display: {
    path: "display.mp4",
    width: 2560,
    height: 1440,
    fps: 60,
    durationMs: 20_000,
    offsetMs: 0,
  },
  cursorPath: "cursor.json",
  capture: {
    mode: "screen",
    rect: { x: 0, y: 0, width: 2560, height: 1440 },
    scaleFactor: 1,
  },
};

const CURSOR: CursorTrackFile = {
  schemaVersion: 1,
  moves: [
    [0, 0.5, 0.5],
    [20_000, 0.5, 0.5],
  ],
  clicks: [
    // A click during the countdown head is ignored.
    [1000, 0.4, 0.4, "left", 1],
    [1100, 0.4, 0.4, "left", 0],
    [8000, 0.2, 0.3, "left", 1],
    [8100, 0.2, 0.3, "left", 0],
  ],
};

const CAMERA: VideoTrackSource = {
  path: "camera.mp4",
  width: 1280,
  height: 720,
  fps: 30,
  durationMs: 16_900,
  offsetMs: 3120,
};

let counter = 0;
const createId = (): string => {
  counter += 1;
  return `id${counter}`;
};

const fakeDeps = (
  overrides: Partial<FinishRecordingDeps> = {}
): FinishRecordingDeps & { saved: StudioProject[] } => {
  const saved: StudioProject[] = [];
  return {
    saved,
    finalizeWebviewTrack: async (args) =>
      args.kind === "camera"
        ? { ...CAMERA, offsetMs: args.offsetMs }
        : { path: "mic.m4a", durationMs: 16_950, offsetMs: args.offsetMs },
    readCursorTrack: async () => CURSOR,
    saveProject: (_dir, project) => {
      saved.push(project);
      return Promise.resolve(project);
    },
    createId,
    ...overrides,
  };
};

describe("buildRecordedProject", () => {
  test("first clip starts after the countdown head and zooms come from later clicks", () => {
    const project = buildRecordedProject({
      result: RESULT,
      projectName: "Demo",
      headMs: 3000,
      cursorTrack: CURSOR,
      now: new Date("2026-11-28T19:00:00.000Z"),
      createId,
    });
    expect(project.edit.clips).toHaveLength(1);
    expect(project.edit.clips[0].sourceStart).toBe(3000);
    expect(project.edit.clips[0].sourceEnd).toBe(20_000);
    expect(project.edit.zooms).toHaveLength(1);
    expect(project.edit.zooms[0].start).toBe(7500);
    expect(project.edit.zooms[0].origin).toBe("auto");
    expect(project.sources.cursorPath).toBe("cursor.json");
    expect(project.sources.camera).toBeUndefined();
    expect(project.kind).toBe("recording");
    expect(project.createdAt).toBe("2026-11-28T19:00:00.000Z");
    // What we build is what the reader accepts unchanged.
    expect(migrateStudioProject(project)).toEqual(project);
  });

  test("without a cursor there are no zooms and no cursorPath", () => {
    const project = buildRecordedProject({
      result: RESULT,
      projectName: "Demo",
      headMs: 0,
      cursorTrack: null,
      now: new Date(),
      createId,
    });
    expect(project.edit.zooms).toEqual([]);
    expect(project.sources.cursorPath).toBeUndefined();
    expect(project.edit.clips[0].sourceStart).toBe(0);
  });
});

describe("finishRecording", () => {
  test("finalizes both tracks with their offsets and writes the project", async () => {
    const calls: string[] = [];
    const deps = fakeDeps();
    const finalize = deps.finalizeWebviewTrack;
    deps.finalizeWebviewTrack = async (args) => {
      calls.push(`${args.kind}:${args.inputName}:${args.offsetMs}`);
      return await finalize(args);
    };
    const output = await finishRecording(
      {
        result: RESULT,
        projectName: "Demo",
        headMs: 3000,
        tracks: [
          {
            kind: "camera",
            ok: true,
            inputName: "camera-raw.webm",
            offsetMs: 3120,
          },
          {
            kind: "microphone",
            ok: true,
            inputName: "microphone-raw.webm",
            offsetMs: 3050,
          },
        ],
      },
      deps
    );
    expect(calls.sort()).toEqual([
      "camera:camera-raw.webm:3120",
      "microphone:microphone-raw.webm:3050",
    ]);
    expect(output.warnings).toEqual([]);
    expect(output.projectId).toBe("p1");
    expect(output.projectDir).toBe("C:/rec/p1");
    expect(deps.saved).toHaveLength(1);
    const saved = deps.saved[0];
    expect(saved.sources.camera?.offsetMs).toBe(3120);
    expect(saved.sources.microphone).toEqual({
      path: "mic.m4a",
      durationMs: 16_950,
      offsetMs: 3050,
    });
  });

  test("a paused track is placed stretch by stretch", async () => {
    const calls: unknown[] = [];
    const deps = fakeDeps({
      finalizeWebviewTrack: (args) => {
        calls.push(args);
        return Promise.resolve({ ...CAMERA, offsetMs: args.offsetMs });
      },
    });
    await finishRecording(
      {
        result: {
          ...RESULT,
          screenSegments: [
            { startedAtEpochMs: 10_000, durationMs: 5000 },
            { startedAtEpochMs: 30_000, durationMs: 15_000 },
          ],
        },
        projectName: "Demo",
        headMs: 0,
        tracks: [
          {
            kind: "camera",
            ok: true,
            inputName: "camera-raw.webm",
            offsetMs: 100,
            spans: [
              // Paused 2 s after the screen, resumed 1 s before it.
              { startEpochMs: 10_100, endEpochMs: 17_000 },
              { startEpochMs: 29_000, endEpochMs: 45_000 },
            ],
          },
        ],
      },
      deps
    );
    expect(calls).toEqual([
      {
        projectDir: "C:/rec/p1",
        kind: "camera",
        inputName: "camera-raw.webm",
        offsetMs: 100,
        pieces: [
          { mediaStartMs: 0, mediaEndMs: 4900, atMs: 0 },
          { mediaStartMs: 7900, mediaEndMs: 22_900, atMs: 4900 },
        ],
      },
    ]);
  });

  test("a failing camera, microphone and cursor still leave a project that opens", async () => {
    const deps = fakeDeps({
      finalizeWebviewTrack: (args) => {
        if (args.kind === "camera") {
          return Promise.reject(new Error("ffmpeg exited with code 1"));
        }
        return Promise.resolve({ path: "mic.m4a", durationMs: 1, offsetMs: 0 });
      },
      readCursorTrack: () => Promise.reject(new Error("Unexpected token")),
    });
    const output = await finishRecording(
      {
        result: RESULT,
        projectName: "Demo",
        headMs: 0,
        tracks: [
          {
            kind: "camera",
            ok: true,
            inputName: "camera-raw.webm",
            offsetMs: 0,
          },
          {
            kind: "microphone",
            ok: false,
            error: "The microphone was unplugged.",
          },
        ],
      },
      deps
    );
    expect(output.warnings).toHaveLength(3);
    expect(output.warnings[0]).toContain("no camera");
    expect(output.warnings.some((w) => w.includes("unplugged"))).toBe(true);
    expect(output.warnings.some((w) => w.includes("mouse"))).toBe(true);
    const saved = deps.saved[0];
    expect(saved.sources.camera).toBeUndefined();
    expect(saved.sources.microphone).toBeUndefined();
    expect(saved.sources.cursorPath).toBeUndefined();
    expect(saved.sources.display?.path).toBe("display.mp4");
  });

  test("a microphone that stopped early is kept and reported", async () => {
    const deps = fakeDeps();
    const output = await finishRecording(
      {
        result: RESULT,
        projectName: "Demo",
        headMs: 0,
        tracks: [
          {
            kind: "microphone",
            ok: true,
            inputName: "microphone-raw.webm",
            offsetMs: 50,
            endedEarly: "The microphone was disconnected.",
          },
        ],
      },
      deps
    );
    expect(deps.saved[0].sources.microphone?.path).toBe("mic.m4a");
    expect(output.warnings).toHaveLength(1);
    expect(output.warnings[0]).toContain("stopped early");
    expect(output.warnings[0]).toContain("disconnected");
  });

  test("a microphone that went quiet without an event is reported", async () => {
    const deps = fakeDeps({
      finalizeWebviewTrack: async ({ offsetMs }) => ({
        path: "mic.m4a",
        durationMs: 8000,
        offsetMs,
      }),
    });
    const output = await finishRecording(
      {
        result: RESULT,
        projectName: "Demo",
        headMs: 0,
        tracks: [
          {
            kind: "microphone",
            ok: true,
            inputName: "microphone-raw.webm",
            offsetMs: 50,
          },
        ],
      },
      deps
    );
    expect(deps.saved[0].sources.microphone?.durationMs).toBe(8000);
    expect(output.warnings).toHaveLength(1);
    expect(output.warnings[0]).toContain("microphone recording stopped early");
  });

  test("a missing cursor file is not a warning", async () => {
    const deps = fakeDeps({ readCursorTrack: async () => null });
    const output = await finishRecording(
      { result: RESULT, projectName: "Demo", headMs: 0, tracks: [] },
      deps
    );
    expect(output.warnings).toEqual([]);
    expect(deps.saved[0].sources.cursorPath).toBeUndefined();
  });

  test("only a failed project write throws, naming the folder", async () => {
    const deps = fakeDeps({
      saveProject: () => Promise.reject(new Error("access denied")),
    });
    await expect(
      finishRecording(
        { result: RESULT, projectName: "Demo", headMs: 0, tracks: [] },
        deps
      )
    ).rejects.toThrow("C:/rec/p1");
  });
});
