import { describe, expect, test } from "bun:test";
import type { RecoveredRecording } from "@/studio/lib/native";
import {
  type FinishRecordingOutput,
  finishRecording,
} from "@/studio/recorder/finish-recording";
import {
  type RecoverRecordingsDeps,
  recoverLostRecordings,
} from "@/studio/recorder/recover-recordings";

const lostTake = (projectId: string): RecoveredRecording => ({
  projectName: `Take ${projectId}`,
  startedAtEpochMs: Date.UTC(2026, 10, 28, 19),
  result: {
    projectId,
    projectDir: `C:/rec/${projectId}`,
    display: {
      path: "display.mp4",
      width: 1920,
      height: 1080,
      fps: 60,
      durationMs: 20_000,
      offsetMs: 0,
    },
    capture: {
      mode: "screen",
      rect: { x: 0, y: 0, width: 1920, height: 1080 },
      scaleFactor: 1,
    },
  },
  tracks: [
    { kind: "microphone", inputName: "microphone-raw.webm", offsetMs: 120 },
  ],
});

const makeDeps = (
  lost: RecoveredRecording[]
): RecoverRecordingsDeps & { added: FinishRecordingOutput[] } => {
  const added: FinishRecordingOutput[] = [];
  return {
    added,
    recover: async () => lost,
    finish: (input) =>
      finishRecording(input, {
        finalizeWebviewTrack: async ({ offsetMs }) => ({
          path: "mic.m4a",
          durationMs: 19_000,
          offsetMs,
        }),
        readCursorTrack: async () => null,
        saveProject: (projectDir, project) =>
          projectDir.endsWith("broken")
            ? Promise.reject(new Error("access denied"))
            : Promise.resolve(project),
      }),
    addProject: (output) => {
      added.push(output);
      return Promise.resolve();
    },
  };
};

describe("recoverLostRecordings", () => {
  test("a lost take becomes a project with its name, date and microphone", async () => {
    const deps = makeDeps([lostTake("p1")]);
    const [output] = await recoverLostRecordings(deps);
    expect(deps.added).toEqual([output]);
    expect(output.warnings).toEqual([]);
    expect(output.project.id).toBe("p1");
    expect(output.project.name).toBe("Take p1");
    expect(output.project.createdAt).toBe("2026-11-28T19:00:00.000Z");
    expect(output.project.edit.clips[0].sourceStart).toBe(0);
    expect(output.project.edit.clips[0].sourceEnd).toBe(20_000);
    expect(output.project.sources.microphone).toEqual({
      path: "mic.m4a",
      durationMs: 19_000,
      offsetMs: 120,
    });
  });

  test("one that fails does not stop the others", async () => {
    const deps = makeDeps([lostTake("broken"), lostTake("p2")]);
    const saved = await recoverLostRecordings(deps);
    expect(saved.map((output) => output.projectId)).toEqual(["p2"]);
    expect(deps.added).toHaveLength(1);
  });
});
