import { describe, expect, test } from "bun:test";
import { buildAudioEditList } from "@/studio/lib/export-plan";
import type { RecordingResult } from "@/studio/lib/native";
import {
  buildRecordedProject,
  type FinishRecordingDeps,
  finishRecording,
} from "@/studio/recorder/finish-recording";
import { migrateStudioProject, type StudioProject } from "@/studio/types";

const RESULT: RecordingResult = {
  projectId: "p1",
  projectDir: "C:/rec/p1",
  display: {
    path: "display.mp4",
    width: 1920,
    height: 1080,
    fps: 60,
    durationMs: 12_000,
    offsetMs: 0,
  },
  capture: {
    mode: "screen",
    rect: { x: 0, y: 0, width: 1920, height: 1080 },
    scaleFactor: 1,
  },
};

const SYSTEM_AUDIO = {
  path: "system-audio.wav",
  durationMs: 12_000,
  offsetMs: 0,
};

const NOW = new Date("2026-11-30T03:00:00.000Z");

let counter = 0;
const createId = (): string => {
  counter += 1;
  return `id${counter}`;
};

const fakeDeps = (): FinishRecordingDeps & { saved: StudioProject[] } => {
  const saved: StudioProject[] = [];
  return {
    saved,
    finalizeWebviewTrack: () =>
      Promise.reject(new Error("no webview tracks in these tests")),
    readCursorTrack: () => Promise.reject(new Error("no cursor")),
    saveProject: (_dir, project) => {
      saved.push(project);
      return Promise.resolve(project);
    },
    createId,
  };
};

describe("system audio in a recorded project", () => {
  test("the Rust track becomes sources.systemAudio unchanged", () => {
    const project = buildRecordedProject({
      result: { ...RESULT, systemAudio: SYSTEM_AUDIO },
      projectName: "Demo",
      headMs: 0,
      cursorTrack: null,
      now: NOW,
      createId,
    });
    expect(project.sources.systemAudio).toEqual(SYSTEM_AUDIO);
    // The reader keeps it: the editor, the waveform and the export see it.
    expect(migrateStudioProject(project).sources.systemAudio).toEqual(
      SYSTEM_AUDIO
    );
  });

  test("without system audio the project has no such source", () => {
    const project = buildRecordedProject({
      result: RESULT,
      projectName: "Demo",
      headMs: 0,
      cursorTrack: null,
      now: NOW,
      createId,
    });
    expect(project.sources).not.toHaveProperty("systemAudio");
  });

  test("the export mixes system audio after the countdown head", () => {
    const project = buildRecordedProject({
      result: { ...RESULT, systemAudio: SYSTEM_AUDIO },
      projectName: "Demo",
      headMs: 3000,
      cursorTrack: null,
      now: NOW,
      createId,
    });
    const segments = buildAudioEditList(project, (name) => `C:/rec/p1/${name}`);
    expect(segments).toHaveLength(1);
    expect(segments[0]).toMatchObject({
      path: "C:/rec/p1/system-audio.wav",
      mediaStartMs: 3000,
      mediaEndMs: 12_000,
      outputStartMs: 0,
    });
  });

  test("a system audio warning reaches the user and the project is still written", async () => {
    const deps = fakeDeps();
    const output = await finishRecording(
      {
        result: {
          ...RESULT,
          systemAudio: { ...SYSTEM_AUDIO, durationMs: 5000 },
          systemAudioWarning:
            "System audio stopped because the playback device was unplugged or changed.",
        },
        projectName: "Demo",
        headMs: 0,
        tracks: [],
        now: NOW,
      },
      deps
    );
    expect(output.warnings).toEqual([
      "System audio stopped because the playback device was unplugged or changed.",
    ]);
    expect(deps.saved).toHaveLength(1);
    // The part before the loss is kept with its real length.
    expect(deps.saved[0].sources.systemAudio?.durationMs).toBe(5000);
  });

  test("no warning when system audio was recorded in full", async () => {
    const deps = fakeDeps();
    const output = await finishRecording(
      {
        result: { ...RESULT, systemAudio: SYSTEM_AUDIO },
        projectName: "Demo",
        headMs: 0,
        tracks: [],
        now: NOW,
      },
      deps
    );
    expect(output.warnings).toEqual([]);
    expect(deps.saved[0].sources.systemAudio).toEqual(SYSTEM_AUDIO);
  });
});
