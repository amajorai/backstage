import { describe, expect, test } from "bun:test";
import {
  CURSOR_TRACK_SCHEMA_VERSION,
  createDefaultEdit,
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_CAMERA_SETTINGS,
  DEFAULT_CURSOR_SETTINGS,
  DEFAULT_FRAME_STYLE,
  DEFAULT_ZOOM_SETTINGS,
  migrateCursorTrackFile,
  migrateStudioProject,
  runMigrations,
  STUDIO_PROJECT_SCHEMA_VERSION,
  UnsupportedSchemaError,
} from "@/studio/types";

// Every project.json and cursor.json is read through these functions, so a
// bug here loses a user's edit or opens a file it must refuse.

const storedProject = (edit: unknown, extra: Record<string, unknown> = {}) => ({
  schemaVersion: STUDIO_PROJECT_SCHEMA_VERSION,
  id: "p1",
  name: "Demo",
  createdAt: "2026-11-01T10:00:00.000Z",
  updatedAt: "2026-11-01T10:00:00.000Z",
  kind: "recording",
  sources: {
    display: {
      path: "display.mp4",
      width: 1920,
      height: 1080,
      fps: 60,
      durationMs: 12_000,
      offsetMs: 0,
    },
  },
  edit,
  ...extra,
});

describe("createDefaultEdit", () => {
  test("one clip over the whole recording at real time", () => {
    const edit = createDefaultEdit(12_000);
    expect(edit.clips).toHaveLength(1);
    expect(edit.clips[0]).toMatchObject({
      sourceStart: 0,
      sourceEnd: 12_000,
      speed: 1,
    });
    expect(edit.zooms).toEqual([]);
  });

  test("a negative duration gives an empty clip, never a reversed one", () => {
    const [clip] = createDefaultEdit(-500).clips;
    expect(clip.sourceStart).toBe(0);
    expect(clip.sourceEnd).toBe(0);
  });

  test("the defaults are copies: changing one edit never changes the next", () => {
    const first = createDefaultEdit(1000);
    first.frame.padding = 0.4;
    first.cursor.size = 4;
    first.camera.size = 0.5;
    first.audio.muted = true;
    first.zoom.enabled = false;
    const second = createDefaultEdit(1000);
    expect(second.frame.padding).toBe(DEFAULT_FRAME_STYLE.padding);
    expect(second.cursor.size).toBe(DEFAULT_CURSOR_SETTINGS.size);
    expect(second.camera.size).toBe(DEFAULT_CAMERA_SETTINGS.size);
    expect(second.audio.muted).toBe(false);
    expect(second.zoom.enabled).toBe(true);
    expect(DEFAULT_FRAME_STYLE.padding).toBe(0.06);
  });

  test("every clip gets its own id", () => {
    expect(createDefaultEdit(1000).clips[0].id).not.toBe(
      createDefaultEdit(1000).clips[0].id
    );
  });
});

describe("migrateStudioProject", () => {
  test("a project without an edit gets the whole default edit", () => {
    const project = migrateStudioProject(storedProject(undefined));
    expect(project.edit.frame).toEqual(DEFAULT_FRAME_STYLE);
    expect(project.edit.cursor).toEqual(DEFAULT_CURSOR_SETTINGS);
    expect(project.edit.camera).toEqual(DEFAULT_CAMERA_SETTINGS);
    expect(project.edit.audio).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(project.edit.zoom).toEqual(DEFAULT_ZOOM_SETTINGS);
    expect(project.edit.zooms).toEqual([]);
    expect(project.edit.clips).toHaveLength(1);
    expect(project.edit.clips[0].sourceEnd).toBe(12_000);
  });

  test("stored settings win over defaults, field by field", () => {
    const project = migrateStudioProject(
      storedProject({
        cursor: { size: 3 },
        camera: { corner: "top-left" },
        audio: { muted: true },
        zoom: { followCursor: 0 },
      })
    );
    expect(project.edit.cursor.size).toBe(3);
    expect(project.edit.cursor.smoothing).toBe(
      DEFAULT_CURSOR_SETTINGS.smoothing
    );
    expect(project.edit.camera.corner).toBe("top-left");
    expect(project.edit.camera.shape).toBe(DEFAULT_CAMERA_SETTINGS.shape);
    expect(project.edit.audio.muted).toBe(true);
    expect(project.edit.audio.microphoneGain).toBe(1);
    expect(project.edit.zoom.followCursor).toBe(0);
    expect(project.edit.zoom.enabled).toBe(true);
  });

  test("stored clips and zooms are kept exactly", () => {
    const clips = [
      { id: "a", sourceStart: 0, sourceEnd: 4000, speed: 1 },
      { id: "b", sourceStart: 6000, sourceEnd: 12_000, speed: 2 },
    ];
    const zooms = [
      {
        id: "z",
        start: 1000,
        end: 3000,
        scale: 2,
        focus: { mode: "cursor" },
        origin: "manual",
      },
    ];
    const project = migrateStudioProject(storedProject({ clips, zooms }));
    expect(project.edit.clips).toEqual(clips);
    expect(project.edit.zooms).toEqual(zooms as never);
  });

  test("a damaged clip list falls back to one full clip", () => {
    for (const clips of ["nope", null, 7, undefined]) {
      const project = migrateStudioProject(storedProject({ clips }));
      expect(project.edit.clips).toHaveLength(1);
      expect(project.edit.clips[0].sourceEnd).toBe(12_000);
    }
  });

  test("an empty clip list is kept: everything was deleted", () => {
    const project = migrateStudioProject(storedProject({ clips: [] }));
    expect(project.edit.clips).toEqual([]);
  });

  test("a damaged zoom list becomes empty", () => {
    for (const zooms of [{}, "x", null, 3]) {
      expect(migrateStudioProject(storedProject({ zooms })).edit.zooms).toEqual(
        []
      );
    }
  });

  test("unknown fields at every level survive a read", () => {
    const project = migrateStudioProject(
      storedProject(
        {
          futureEditField: { a: 1 },
          frame: { futureFrameField: "x" },
          cursor: { futureCursorField: true },
        },
        { futureTopField: [1, 2] }
      )
    ) as unknown as Record<string, unknown> & {
      edit: Record<string, Record<string, unknown>>;
      sources: Record<string, unknown>;
    };
    expect(project.futureTopField).toEqual([1, 2]);
    expect(project.edit.futureEditField).toEqual({ a: 1 });
    expect(project.edit.frame.futureFrameField).toBe("x");
    expect(project.edit.cursor.futureCursorField).toBe(true);
    expect(project.name).toBe("Demo");
    expect(project.createdAt).toBe("2026-11-01T10:00:00.000Z");
  });

  test("reading twice gives the same project (migration is idempotent)", () => {
    const once = migrateStudioProject(storedProject({ cursor: { size: 2 } }));
    const twice = migrateStudioProject(JSON.parse(JSON.stringify(once)));
    expect(twice).toEqual(once);
  });

  test("a project without sources still opens with an empty clip", () => {
    const project = migrateStudioProject({ schemaVersion: 1, edit: {} });
    expect(project.edit.clips[0].sourceEnd).toBe(0);
  });

  test("a newer project is refused with both versions in the error", () => {
    const newer = STUDIO_PROJECT_SCHEMA_VERSION + 3;
    let caught: unknown;
    try {
      migrateStudioProject(storedProject({}, { schemaVersion: newer }));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(UnsupportedSchemaError);
    const error = caught as UnsupportedSchemaError;
    expect(error.found).toBe(newer);
    expect(error.supported).toBe(STUDIO_PROJECT_SCHEMA_VERSION);
    expect(error.name).toBe("UnsupportedSchemaError");
    expect(error.message).toContain(`schema ${newer}`);
  });

  test("data without a numeric schemaVersion is not a project", () => {
    for (const data of [
      null,
      undefined,
      42,
      "project",
      [],
      {},
      { schemaVersion: "1" },
      { schemaVersion: null },
    ]) {
      expect(() => migrateStudioProject(data)).toThrow("schemaVersion missing");
    }
  });
});

describe("migrateCursorTrackFile", () => {
  test("a current file passes through", () => {
    const file = {
      schemaVersion: 1,
      moves: [
        [0, 0.1, 0.2],
        [10, 0.3, 0.4],
      ],
      clicks: [[5, 0.1, 0.2, "left", 1]],
    };
    expect(migrateCursorTrackFile(file)).toEqual(file as never);
  });

  test("missing or damaged arrays become empty", () => {
    const track = migrateCursorTrackFile({
      schemaVersion: 1,
      moves: "x",
      clicks: { 0: 1 },
    });
    expect(track.moves).toEqual([]);
    expect(track.clicks).toEqual([]);
    expect(migrateCursorTrackFile({ schemaVersion: 1 }).moves).toEqual([]);
  });

  test("the result always carries the current schema version", () => {
    expect(
      migrateCursorTrackFile({ schemaVersion: 0, moves: [], clicks: [] })
        .schemaVersion
    ).toBe(CURSOR_TRACK_SCHEMA_VERSION);
  });

  test("a newer cursor track is refused, a non-track is rejected", () => {
    expect(() =>
      migrateCursorTrackFile({ schemaVersion: CURSOR_TRACK_SCHEMA_VERSION + 1 })
    ).toThrow(UnsupportedSchemaError);
    expect(() => migrateCursorTrackFile({ moves: [] })).toThrow(
      "schemaVersion missing"
    );
    expect(() => migrateCursorTrackFile(null)).toThrow("schemaVersion missing");
  });
});

describe("runMigrations", () => {
  // The step table is empty in schema 1. These tests pin how a chain of steps
  // runs once the first one is added.
  const steps = {
    1: (data: { schemaVersion: number } & Record<string, unknown>) => ({
      ...data,
      schemaVersion: 2,
      log: [...((data.log as string[]) ?? []), "1->2"],
    }),
    2: (data: { schemaVersion: number } & Record<string, unknown>) => ({
      ...data,
      schemaVersion: 3,
      log: [...((data.log as string[]) ?? []), "2->3"],
    }),
  };

  test("runs every step from the stored version on, in order", () => {
    expect(runMigrations({ schemaVersion: 1, keep: "me" }, steps)).toEqual({
      schemaVersion: 3,
      keep: "me",
      log: ["1->2", "2->3"],
    });
    expect(runMigrations({ schemaVersion: 2 }, steps)).toEqual({
      schemaVersion: 3,
      log: ["2->3"],
    });
  });

  test("stops at a version without a step and changes nothing then", () => {
    const current = { schemaVersion: 3, a: 1 };
    expect(runMigrations(current, steps)).toBe(current);
    expect(runMigrations(current, {})).toBe(current);
  });
});
