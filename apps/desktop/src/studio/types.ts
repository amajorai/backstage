// Studio (recording + video editing) data model.
//
// Everything here is persisted to `<appData>/recordings/<id>/project.json` or
// `cursor.json`, so it follows the data versioning contract in
// `.claude/CLAUDE.md`: every file carries `schemaVersion`, is read through
// `migrateStudioProject` / `migrateCursorTrackFile`, and fields are only ever
// added (optional, with a default that keeps old behaviour).
//
// Time units: milliseconds. "Source time" is measured from the start of the
// recording; "output time" is the position in the edited video after clips
// (trims, cuts, speed changes) are applied. Zooms, cursor samples and track
// offsets are all in source time so cutting a clip never shifts them.

// v2 (local AI): `transcripts` on the project and `edit.captions`.
export const STUDIO_PROJECT_SCHEMA_VERSION = 2;
export const CURSOR_TRACK_SCHEMA_VERSION = 1;

// ---------------------------------------------------------------------------
// Source media
// ---------------------------------------------------------------------------

export interface VideoTrackSource {
  /** File name relative to the project folder, e.g. `display.mp4`. */
  path: string;
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  /**
   * Milliseconds after the recording start at which this track's first frame
   * was captured. 0 for the screen track; the camera usually starts a little
   * later or earlier. Source time `t` maps to media time `t - offsetMs`.
   */
  offsetMs: number;
  hasAudio?: boolean;
}

export interface AudioTrackSource {
  path: string;
  durationMs: number;
  offsetMs: number;
}

export type CaptureMode = "screen" | "window" | "region";

export interface CaptureInfo {
  mode: CaptureMode;
  /** Captured rectangle in physical desktop pixels. */
  rect: { x: number; y: number; width: number; height: number };
  /** Device pixel ratio of the captured monitor (cursor size depends on it). */
  scaleFactor: number;
  monitorName?: string;
  windowTitle?: string;
}

export interface StudioSources {
  /** The screen recording, or an imported video file. */
  display: VideoTrackSource;
  camera?: VideoTrackSource;
  microphone?: AudioTrackSource;
  systemAudio?: AudioTrackSource;
  /** File name of the cursor telemetry (`cursor.json`), when one was recorded. */
  cursorPath?: string;
  capture?: CaptureInfo;
}

// ---------------------------------------------------------------------------
// Cursor telemetry (cursor.json)
// ---------------------------------------------------------------------------

export type MouseButton = "left" | "right" | "middle";

/**
 * On-disk cursor telemetry. Positions are normalized to the captured
 * rectangle: (0,0) is its top-left corner, (1,1) its bottom-right. Values
 * outside 0..1 mean the pointer left the captured area.
 *
 * Arrays instead of objects keep a ten minute recording (72k samples at
 * 120 Hz) at a few hundred kilobytes.
 */
export interface CursorTrackFile {
  schemaVersion: number;
  /** `[tMs, x, y]`, sorted by time. */
  moves: [number, number, number][];
  /** `[tMs, x, y, button, pressed]` where pressed is 1 on press, 0 on release. */
  clicks: [number, number, number, MouseButton, 0 | 1][];
}

export interface CursorClick {
  t: number;
  x: number;
  y: number;
  button: MouseButton;
}

// ---------------------------------------------------------------------------
// Edit settings
// ---------------------------------------------------------------------------

/** A kept piece of the source. Clips are ordered and never overlap in source time. */
export interface Clip {
  id: string;
  sourceStart: number;
  sourceEnd: number;
  /** Playback rate, 0.25 to 8. 1 is real time. */
  speed: number;
}

export type ZoomFocus =
  | { mode: "cursor" }
  | { mode: "fixed"; x: number; y: number };

export interface ZoomSegment {
  id: string;
  /** Source time at which the zoom starts easing in. */
  start: number;
  /** Source time at which the zoom has fully eased out. */
  end: number;
  /** 1 is no zoom. */
  scale: number;
  focus: ZoomFocus;
  /** "auto" segments were generated from clicks and are replaced on regenerate. */
  origin: "auto" | "manual";
  easeInMs?: number;
  easeOutMs?: number;
}

export type AspectRatio =
  | "auto"
  | "16:9"
  | "9:16"
  | "1:1"
  | "4:3"
  | "4:5"
  | "21:9";

export type BackgroundStyle =
  | { type: "none" }
  | { type: "color"; color: string }
  | { type: "gradient"; from: string; to: string; angle: number }
  | {
      type: "image";
      /** File name inside the project folder, or an absolute path. */
      path: string;
      blur: number;
    };

export interface FrameStyle {
  aspect: AspectRatio;
  background: BackgroundStyle;
  /** Space around the video as a fraction of the shorter output side, 0 to 0.4. */
  padding: number;
  /** Corner radius as a fraction of the shorter side of the video rect, 0 to 0.5. */
  radius: number;
  /** Drop shadow strength, 0 to 1. */
  shadow: number;
}

export type CursorStyle = "arrow" | "circle";

export interface CursorSettings {
  show: boolean;
  /** Multiplier of the natural cursor size, 0.5 to 4. */
  size: number;
  /** 0 keeps the raw path, 1 is the heaviest smoothing. */
  smoothing: number;
  style: CursorStyle;
  /** Expanding ring on press. */
  clickEffect: boolean;
  /** Fade the cursor out after it rests this long (ms). 0 never hides it. */
  hideWhenIdleMs: number;
}

export type CameraShape = "circle" | "rounded" | "square";
export type CameraCorner =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";

export interface CameraSettings {
  show: boolean;
  shape: CameraShape;
  /** Diameter or side as a fraction of the shorter output side, 0.08 to 0.5. */
  size: number;
  corner: CameraCorner;
  /** Custom centre (normalized to the output frame); overrides `corner` when set. */
  position?: { x: number; y: number };
  mirror: boolean;
  /** Shrink factor applied while a zoom is active, 0.5 to 1. 1 keeps the size. */
  scaleDuringZoom: number;
}

export interface AudioSettings {
  microphoneGain: number;
  systemGain: number;
  muted: boolean;
}

export interface ZoomSettings {
  /** Master switch: off renders every frame at scale 1. */
  enabled: boolean;
  /** How quickly the view follows the cursor inside a zoom, 0 (locked) to 1 (tight). */
  followCursor: number;
}

export type CaptionPosition = "bottom" | "middle" | "top";

export interface CaptionSettings {
  /** Draw captions from the transcript in the preview and the export. */
  enabled: boolean;
  position: CaptionPosition;
  /** Text height as a fraction of the shorter output side, 0.02 to 0.12. */
  size: number;
  /** Most words on one caption line, 1 to 12. */
  maxWordsPerLine: number;
}

export interface VideoEdit {
  frame: FrameStyle;
  clips: Clip[];
  zoom: ZoomSettings;
  zooms: ZoomSegment[];
  cursor: CursorSettings;
  camera: CameraSettings;
  audio: AudioSettings;
  captions: CaptionSettings;
}

// ---------------------------------------------------------------------------
// Transcripts (local AI)
// ---------------------------------------------------------------------------

/** The audio a transcript was made from. */
export type SpeechSourceKind = "microphone" | "display" | "systemAudio";

/** One spoken word. Times are SOURCE time in milliseconds. */
export interface TranscriptWord {
  text: string;
  start: number;
  end: number;
}

export interface TranscriptModel {
  /**
   * Engine that made the transcript, e.g. `parakeet-tdt-0.6b-v3`. Kept so
   * transcripts of different engines can sit side by side.
   */
  engine: string;
  /** Model name as the engine reports it. */
  name: string;
  version: string;
}

export interface Transcript {
  /** Which audio of the project was transcribed. One transcript per source. */
  source: SpeechSourceKind;
  model: TranscriptModel;
  /** ISO time of the run. */
  createdAt: string;
  /** Language code when the engine reports one. */
  language?: string;
  words: TranscriptWord[];
}

export interface StudioProject {
  schemaVersion: number;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  kind: "recording" | "imported";
  sources: StudioSources;
  edit: VideoEdit;
  /**
   * Transcripts made on this PC, at most one per audio source. Optional so
   * code that creates a project need not know about it; every read fills it.
   */
  transcripts?: Transcript[];
}

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

export const MIN_CLIP_SPEED = 0.25;
export const MAX_CLIP_SPEED = 8;
export const MIN_ZOOM_SCALE = 1;
export const MAX_ZOOM_SCALE = 5;
export const DEFAULT_ZOOM_SCALE = 2;
export const DEFAULT_ZOOM_EASE_MS = 450;

export const DEFAULT_FRAME_STYLE: FrameStyle = {
  aspect: "auto",
  background: { type: "gradient", from: "#5c0a1c", to: "#c21a34", angle: 160 },
  padding: 0.06,
  radius: 0.03,
  shadow: 0.6,
};

export const DEFAULT_CURSOR_SETTINGS: CursorSettings = {
  show: true,
  size: 1.5,
  smoothing: 0.5,
  style: "arrow",
  clickEffect: true,
  hideWhenIdleMs: 0,
};

export const DEFAULT_CAMERA_SETTINGS: CameraSettings = {
  show: true,
  shape: "circle",
  size: 0.22,
  corner: "bottom-right",
  mirror: true,
  scaleDuringZoom: 0.8,
};

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  microphoneGain: 1,
  systemGain: 1,
  muted: false,
};

export const DEFAULT_ZOOM_SETTINGS: ZoomSettings = {
  enabled: true,
  followCursor: 0.6,
};

export const MIN_CAPTION_SIZE = 0.02;
export const MAX_CAPTION_SIZE = 0.12;
export const MIN_CAPTION_WORDS = 1;
export const MAX_CAPTION_WORDS = 12;

export const DEFAULT_CAPTION_SETTINGS: CaptionSettings = {
  enabled: false,
  position: "bottom",
  size: 0.05,
  maxWordsPerLine: 6,
};

export const createDefaultEdit = (durationMs: number): VideoEdit => ({
  frame: { ...DEFAULT_FRAME_STYLE },
  clips: [
    {
      id: crypto.randomUUID(),
      sourceStart: 0,
      sourceEnd: Math.max(0, durationMs),
      speed: 1,
    },
  ],
  zoom: { ...DEFAULT_ZOOM_SETTINGS },
  zooms: [],
  cursor: { ...DEFAULT_CURSOR_SETTINGS },
  camera: { ...DEFAULT_CAMERA_SETTINGS },
  audio: { ...DEFAULT_AUDIO_SETTINGS },
  captions: { ...DEFAULT_CAPTION_SETTINGS },
});

// ---------------------------------------------------------------------------
// Migrations (run on every read)
// ---------------------------------------------------------------------------

type Versioned = { schemaVersion: number } & Record<string, unknown>;
type Migration = (data: Versioned) => Versioned;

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

const PROJECT_MIGRATIONS: Record<number, Migration> = {
  1: migrateProjectV1ToV2,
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
  const defaults = createDefaultEdit(
    migrated.sources?.display?.durationMs ?? 0
  );
  const edit: Partial<VideoEdit> = migrated.edit ?? {};
  return {
    ...migrated,
    transcripts: Array.isArray(migrated.transcripts)
      ? migrated.transcripts
      : [],
    edit: {
      // Keep keys this version does not know, so a same-schema file written
      // by a later build round-trips without losing them.
      ...edit,
      frame: { ...defaults.frame, ...edit.frame },
      clips:
        Array.isArray(edit.clips) && edit.clips.length > 0
          ? edit.clips
          : defaults.clips,
      zoom: { ...defaults.zoom, ...edit.zoom },
      zooms: Array.isArray(edit.zooms) ? edit.zooms : [],
      cursor: { ...defaults.cursor, ...edit.cursor },
      camera: { ...defaults.camera, ...edit.camera },
      audio: { ...defaults.audio, ...edit.audio },
      captions: { ...defaults.captions, ...edit.captions },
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
