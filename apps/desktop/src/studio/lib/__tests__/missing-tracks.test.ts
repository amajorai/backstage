import { describe, expect, test } from "bun:test";
import { missingTracksMessage } from "@/studio/lib/missing-tracks";
import type { StudioSources } from "@/studio/types";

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
