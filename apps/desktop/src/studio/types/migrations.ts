// Migrations of `project.json` and `cursor.json`, run on every read (data
// versioning contract in `.claude/CLAUDE.md`). Re-exported by `@/studio/types`.

import {
  BLANK_FRAME_STYLE,
  CURSOR_TRACK_SCHEMA_VERSION,
  createDefaultEdit,
  STUDIO_PROJECT_SCHEMA_VERSION,
} from "@/studio/types/defaults";
import type { StudioProject, VideoEdit } from "@/studio/types/edit";
import type { CursorTrackFile } from "@/studio/types/media";

type Versioned = { schemaVersion: number } & Record<string, unknown>;
type Migration = (data: Versioned) => Versioned;
type PlainObject = Record<string, unknown>;

const isPlainObject = (value: unknown): value is PlainObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Length of the recording a stored project describes, 0 when it has none. */
const storedDisplayDuration = (data: PlainObject): number => {
  const sources = isPlainObject(data.sources) ? data.sources : {};
  const display = isPlainObject(sources.display) ? sources.display : {};
  return typeof display.durationMs === "number" ? display.durationMs : 0;
};

/**
 * v1 to v2: projects gain `transcripts` (none yet) and `edit.captions`
 * (filled with the defaults by `migrateStudioProject`). Nothing is renamed or
 * dropped; a `transcripts` value that is already there is kept.
 */
const migrateProjectV1ToV2: Migration = (data) => ({
  ...data,
  schemaVersion: 2,
  transcripts: Array.isArray(data.transcripts) ? data.transcripts : [],
});

/**
 * v2 to v3 (standalone editor): the edit gains an empty media bin, no
 * overlay or audio tracks and default main-track flags. Clips keep every
 * field: a clip without `mediaId` is a piece of the recording, exactly what
 * every v2 clip was, so the video looks and sounds the same.
 *
 * A v2 main track was never empty: an empty or damaged clip list meant "the
 * whole recording" and becomes that one clip here. From v3 on an empty list
 * is a real state (everything deleted, or a blank project) and is kept.
 */
export const migrateProjectV2ToV3: Migration = (data) => {
  const edit = isPlainObject(data.edit) ? data.edit : {};
  const hasClips = Array.isArray(edit.clips) && edit.clips.length > 0;
  return {
    ...data,
    schemaVersion: 3,
    edit: {
      ...edit,
      clips: hasClips
        ? edit.clips
        : createDefaultEdit(storedDisplayDuration(data)).clips,
      media: Array.isArray(edit.media) ? edit.media : [],
      tracks: Array.isArray(edit.tracks) ? edit.tracks : [],
      mainTrack: isPlainObject(edit.mainTrack) ? edit.mainTrack : {},
    },
  };
};

const PROJECT_MIGRATIONS: Record<number, Migration> = {
  1: migrateProjectV1ToV2,
  2: migrateProjectV2ToV3,
};
const CURSOR_MIGRATIONS: Record<number, Migration> = {};

/** Exported for tests; the app goes through `migrateStudioProject`. */
export const runMigrations = (
  data: Versioned,
  migrations: Record<number, Migration>
): Versioned => {
  let current = data;
  while (current.schemaVersion in migrations) {
    current = migrations[current.schemaVersion](current);
  }
  return current;
};

const isVersioned = (data: unknown): data is Versioned =>
  typeof data === "object" &&
  data !== null &&
  typeof (data as { schemaVersion?: unknown }).schemaVersion === "number";

export class UnsupportedSchemaError extends Error {
  readonly found: number;
  readonly supported: number;

  constructor(what: string, found: number, supported: number) {
    super(
      `${what} was saved by a newer version of Backstage (schema ${found}, this version reads up to ${supported}).`
    );
    this.name = "UnsupportedSchemaError";
    this.found = found;
    this.supported = supported;
  }
}

/**
 * Brings a parsed `project.json` to the current schema and fills every edit
 * setting that an older writer did not know with its default. Throws
 * `UnsupportedSchemaError` for a file written by a newer app version, so a
 * newer project is never opened and saved back with fields missing.
 */
export const migrateStudioProject = (data: unknown): StudioProject => {
  if (!isVersioned(data)) {
    throw new Error("Not a Backstage recording project: schemaVersion missing");
  }
  if (data.schemaVersion > STUDIO_PROJECT_SCHEMA_VERSION) {
    throw new UnsupportedSchemaError(
      "This recording",
      data.schemaVersion,
      STUDIO_PROJECT_SCHEMA_VERSION
    );
  }
  const migrated = runMigrations(
    data,
    PROJECT_MIGRATIONS
  ) as unknown as StudioProject;
  const displayMs = storedDisplayDuration(migrated as unknown as PlainObject);
  const defaults = createDefaultEdit(displayMs);
  const edit: Partial<VideoEdit> = isPlainObject(migrated.edit)
    ? migrated.edit
    : {};
  const hasDisplay = isPlainObject(migrated.sources?.display);
  let clips = defaults.clips;
  if (Array.isArray(edit.clips)) {
    clips = edit.clips;
  } else if (!hasDisplay) {
    // A blank project with a damaged list: there is no recording to fall back on.
    clips = [];
  }
  return {
    ...migrated,
    sources: isPlainObject(migrated.sources) ? migrated.sources : {},
    transcripts: Array.isArray(migrated.transcripts)
      ? migrated.transcripts
      : [],
    edit: {
      // Keep keys this version does not know, so a same-schema file written
      // by a later build round-trips without losing them.
      ...edit,
      frame: {
        ...(hasDisplay ? defaults.frame : BLANK_FRAME_STYLE),
        ...edit.frame,
      },
      clips,
      zoom: { ...defaults.zoom, ...edit.zoom },
      zooms: Array.isArray(edit.zooms) ? edit.zooms : [],
      cursor: { ...defaults.cursor, ...edit.cursor },
      camera: { ...defaults.camera, ...edit.camera },
      audio: { ...defaults.audio, ...edit.audio },
      captions: { ...defaults.captions, ...edit.captions },
      media: Array.isArray(edit.media) ? edit.media : [],
      tracks: Array.isArray(edit.tracks) ? edit.tracks : [],
      mainTrack: isPlainObject(edit.mainTrack) ? edit.mainTrack : {},
    },
  };
};

export const migrateCursorTrackFile = (data: unknown): CursorTrackFile => {
  if (!isVersioned(data)) {
    throw new Error("Not a cursor track: schemaVersion missing");
  }
  if (data.schemaVersion > CURSOR_TRACK_SCHEMA_VERSION) {
    throw new UnsupportedSchemaError(
      "This cursor track",
      data.schemaVersion,
      CURSOR_TRACK_SCHEMA_VERSION
    );
  }
  const migrated = runMigrations(
    data,
    CURSOR_MIGRATIONS
  ) as unknown as CursorTrackFile;
  return {
    schemaVersion: CURSOR_TRACK_SCHEMA_VERSION,
    moves: Array.isArray(migrated.moves) ? migrated.moves : [],
    clicks: Array.isArray(migrated.clicks) ? migrated.clicks : [],
  };
};
