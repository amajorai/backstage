import { describe, expect, test } from "bun:test";
import {
  BLANK_FRAME_STYLE,
  createBlankProject,
  DEFAULT_FRAME_STYLE,
  hasRecording,
  migrateStudioProject,
  STUDIO_PROJECT_SCHEMA_VERSION,
} from "@/studio/types";

// Schema 3 (standalone editor): media bin, overlay and audio tracks, and
// blank projects without a recording.

const V2_PROJECT = {
  schemaVersion: 2,
  id: "p1",
  name: "Recording",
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
  },
  transcripts: [],
  edit: {
    clips: [{ id: "c1", sourceStart: 500, sourceEnd: 9000, speed: 1.5 }],
  },
};

const NOW = new Date(Date.UTC(2026, 11, 5));

describe("project schema v3 (standalone editor)", () => {
  test("the current version is 3", () => {
    expect(STUDIO_PROJECT_SCHEMA_VERSION).toBe(3);
  });

  test("a v2 project gains an empty media bin and no tracks, its clips unchanged", () => {
    const project = migrateStudioProject(structuredClone(V2_PROJECT));
    expect(project.schemaVersion).toBe(3);
    expect(project.edit.clips).toEqual(V2_PROJECT.edit.clips);
    expect(project.edit.media).toEqual([]);
    expect(project.edit.tracks).toEqual([]);
    expect(project.edit.mainTrack).toEqual({});
    expect(project.edit.frame).toEqual(DEFAULT_FRAME_STYLE);
    expect(hasRecording(project)).toBe(true);
  });

  test("an empty v2 clip list still means the whole recording", () => {
    const project = migrateStudioProject({
      ...structuredClone(V2_PROJECT),
      edit: { clips: [] },
    });
    expect(project.edit.clips).toHaveLength(1);
    expect(project.edit.clips[0]).toMatchObject({
      sourceStart: 0,
      sourceEnd: 12_000,
    });
  });

  test("a blank project reads back with no recording and an empty timeline", () => {
    const blank = createBlankProject({ id: "b1", name: "New video", now: NOW });
    const project = migrateStudioProject(structuredClone(blank));
    expect(hasRecording(project)).toBe(false);
    expect(project.sources).toEqual({});
    expect(project.edit.clips).toEqual([]);
    expect(project.edit.frame).toEqual(BLANK_FRAME_STYLE);
  });

  test("a blank project with a damaged clip list gets no clips, not a recording clip", () => {
    const blank = createBlankProject({ id: "b1", name: "New video", now: NOW });
    const stored = { ...blank, edit: { ...blank.edit, clips: "damaged" } };
    expect(migrateStudioProject(stored).edit.clips).toEqual([]);
  });
});
