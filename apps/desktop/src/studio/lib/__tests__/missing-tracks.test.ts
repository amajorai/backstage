import { describe, expect, test } from "bun:test";
import { buildAudioEditList } from "@/studio/lib/export-plan";
import {
  missingTracksMessage,
  withoutMissingTracks,
} from "@/studio/lib/missing-tracks";
import {
  createDefaultEdit,
  type RecordingProject,
  STUDIO_PROJECT_SCHEMA_VERSION,
  type StudioSources,
} from "@/studio/types";

const audio = (path: string) => ({ path, durationMs: 1000, offsetMs: 0 });

const sources: StudioSources = {
  camera: {
    path: "camera.mp4",
    width: 1280,
    height: 720,
    fps: 30,
    durationMs: 1000,
    offsetMs: 0,
  },
  microphone: audio("microphone.m4a"),
  systemAudio: audio("system.m4a"),
};
const NONE = { camera: null, microphone: null, systemAudio: null };

describe("missingTracksMessage", () => {
  test("says nothing when every file is there", () => {
    const media = { camera: "a", microphone: "b", systemAudio: "c" };
    expect(missingTracksMessage(sources, media)).toBeNull();
  });

  test("says nothing about tracks the recording never had", () => {
    expect(missingTracksMessage({}, NONE)).toBeNull();
    expect(
      missingTracksMessage(
        { microphone: sources.microphone },
        { ...NONE, microphone: "b" }
      )
    ).toBeNull();
  });

  test("names the one file that is gone", () => {
    expect(
      missingTracksMessage(sources, {
        camera: "a",
        microphone: null,
        systemAudio: "c",
      })
    ).toBe(
      "The microphone file is no longer in the project folder. The recording opens without it."
    );
  });

  test("names all of them in one message", () => {
    expect(missingTracksMessage(sources, { ...NONE, camera: "a" })).toBe(
      "The microphone and system audio files are no longer in the project folder. The recording opens without them."
    );
    expect(missingTracksMessage(sources, NONE)).toBe(
      "The camera, microphone and system audio files are no longer in the project folder. The recording opens without them."
    );
  });
});

describe("withoutMissingTracks", () => {
  const display = {
    path: "display.mp4",
    width: 1920,
    height: 1080,
    fps: 60,
    durationMs: 1000,
    offsetMs: 0,
  };
  const project: RecordingProject = {
    schemaVersion: STUDIO_PROJECT_SCHEMA_VERSION,
    id: "p1",
    name: "Demo",
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-01T10:00:00.000Z",
    kind: "recording",
    sources: { ...sources, display },
    edit: createDefaultEdit(1000),
  };
  const soundFiles = (of: RecordingProject) =>
    buildAudioEditList(of, (fileName) => fileName).map(({ path }) => path);

  test("an export leaves out the files that are gone", async () => {
    expect(soundFiles(project)).toContain("microphone.m4a");
    const gone = ["camera.mp4", "microphone.m4a"];
    const left = await withoutMissingTracks(project, (fileName) =>
      Promise.resolve(!gone.includes(fileName))
    );
    expect(left.sources.camera).toBeUndefined();
    expect(left.sources.microphone).toBeUndefined();
    expect(left.sources.systemAudio).toEqual(sources.systemAudio);
    expect(left.sources.display).toEqual(display);
    expect(soundFiles(left)).toContain("system.m4a");
    expect(soundFiles(left)).not.toContain("microphone.m4a");
    // The project in the editor keeps them: the files may come back.
    expect(project.sources.camera).toEqual(sources.camera);
  });

  test("nothing changes when every file is there", async () => {
    const left = await withoutMissingTracks(project, () =>
      Promise.resolve(true)
    );
    expect(left).toEqual(project);
  });

  test("a file that could not be checked stays", async () => {
    const left = await withoutMissingTracks(project, () =>
      Promise.reject(new Error("not allowed"))
    );
    expect(left).toEqual(project);
  });
});
