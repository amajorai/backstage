import { describe, expect, test } from "bun:test";
import {
  DEFAULT_CAPTION_SETTINGS,
  migrateStudioProject,
  STUDIO_PROJECT_SCHEMA_VERSION,
  UnsupportedSchemaError,
} from "@/studio/types";

const V1_PROJECT = {
  schemaVersion: 1,
  id: "p1",
  name: "Old recording",
  createdAt: "2026-11-01T00:00:00Z",
  updatedAt: "2026-11-02T00:00:00Z",
  kind: "recording",
  sources: {
    display: {
      path: "display.mp4",
      width: 1920,
      height: 1080,
      fps: 30,
      durationMs: 12_000,
      offsetMs: 0,
    },
    microphone: { path: "mic.m4a", durationMs: 11_500, offsetMs: 250 },
  },
  edit: {
    clips: [{ id: "c1", sourceStart: 500, sourceEnd: 9000, speed: 1.5 }],
    audio: { microphoneGain: 0.7, systemGain: 1, muted: false },
    somethingNewer: { keep: true },
  },
  unknownTopLevel: "kept",
};

describe("project schema v2 (local AI)", () => {
  test("a v1 project gains an empty transcript list and default captions, nothing is lost", () => {
    const project = migrateStudioProject(structuredClone(V1_PROJECT));
    // Read on through every later migration (v3: see schema-v3.test.ts).
    expect(project.schemaVersion).toBe(STUDIO_PROJECT_SCHEMA_VERSION);
    expect(project.transcripts).toEqual([]);
    expect(project.edit.captions).toEqual(DEFAULT_CAPTION_SETTINGS);
    expect(project.edit.clips).toEqual(V1_PROJECT.edit.clips);
    expect(project.edit.audio.microphoneGain).toBe(0.7);
    expect(project.sources).toEqual(
      V1_PROJECT.sources as unknown as typeof project.sources
    );
    expect(project.name).toBe("Old recording");
    expect(project.updatedAt).toBe("2026-11-02T00:00:00Z");
    expect(
      (project.edit as unknown as { somethingNewer: unknown }).somethingNewer
    ).toEqual({ keep: true });
    expect(
      (project as unknown as { unknownTopLevel: string }).unknownTopLevel
    ).toBe("kept");
  });

  test("a v2 project keeps its transcripts and caption settings", () => {
    const transcripts = [
      {
        source: "microphone",
        model: {
          engine: "parakeet-tdt-0.6b-v3",
          name: "NVIDIA Parakeet TDT 0.6B v3",
          version: "e5356bf6e24bdb7a269536b0e9e7869bc034b893",
        },
        createdAt: "2026-11-29T00:00:00Z",
        words: [{ text: "hi", start: 300, end: 500 }],
      },
    ];
    const project = migrateStudioProject({
      ...structuredClone(V1_PROJECT),
      schemaVersion: 2,
      transcripts,
      edit: {
        ...structuredClone(V1_PROJECT.edit),
        captions: { enabled: true, position: "top", maxWordsPerLine: 4 },
      },
    });
    expect(project.transcripts).toEqual(
      transcripts as unknown as typeof project.transcripts
    );
    expect(project.edit.captions).toEqual({
      enabled: true,
      position: "top",
      size: DEFAULT_CAPTION_SETTINGS.size,
      maxWordsPerLine: 4,
    });
  });

  test("a damaged transcripts value becomes an empty list instead of breaking the editor", () => {
    const project = migrateStudioProject({
      ...structuredClone(V1_PROJECT),
      schemaVersion: 2,
      transcripts: "oops",
    });
    expect(project.transcripts).toEqual([]);
  });

  test("a project from a newer app is refused, so it is never saved back without its fields", () => {
    expect(() =>
      migrateStudioProject({
        ...structuredClone(V1_PROJECT),
        schemaVersion: STUDIO_PROJECT_SCHEMA_VERSION + 1,
      })
    ).toThrow(UnsupportedSchemaError);
  });
});
