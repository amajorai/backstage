// Media of a studio project: the recording's own tracks (`StudioSources`),
// its cursor telemetry, and the files imported into the media bin
// (`MediaAsset`). Re-exported by `@/studio/types`.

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

/**
 * The tracks of the project's recording (or of the video a v2 project was
 * imported from). All of them share one clock, the recording's "source
 * time". A blank project (schema 3, "New video") has none of them: every
 * picture and sound then comes from the media bin.
 */
export interface StudioSources {
  /** The screen recording, or an imported video file. Absent in a blank project. */
  display?: VideoTrackSource;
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
// Media bin (schema 3)
// ---------------------------------------------------------------------------

export type MediaKind = "video" | "image" | "audio";

/**
 * A file imported into the project (`<projectDir>/media/<id>.<ext>`). The
 * recording itself is not an asset: it is reached through the fixed ids
 * below and its data stays in `StudioSources`.
 */
export interface MediaAsset {
  id: string;
  kind: MediaKind;
  /** Shown in the media bin: the original file name. */
  name: string;
  /** File name relative to the project folder, e.g. `media/<id>.mp4`. */
  path: string;
  /** Length of the file. 0 for images (a still has no length of its own). */
  durationMs: number;
  /** Pixel size (video, image). */
  width?: number;
  height?: number;
  /** Frame rate (video). */
  fps?: number;
  /** True when a video file carries sound. */
  hasAudio?: boolean;
  /** Size of the project copy in bytes, when known. */
  sizeBytes?: number;
  /** Absolute path the file was imported from, used to relink a lost file. */
  originalPath?: string;
  /** ISO time of the import. */
  importedAt: string;
  /**
   * Reversed copy of a video (`media/<id>.reversed.mp4`), made once by the
   * `studio_reverse_media` command the first time a clip of it is reversed.
   */
  reversedPath?: string;
}

/** Media id of the recording's picture (`sources.display`). */
export const PRIMARY_MEDIA_ID = "primary";
/** Media id of the recording's microphone track (`sources.microphone`). */
export const PRIMARY_MICROPHONE_MEDIA_ID = "primary:microphone";
/** Media id of the recording's system audio (`sources.systemAudio`). */
export const PRIMARY_SYSTEM_AUDIO_MEDIA_ID = "primary:system-audio";

/** True for the ids that point into `StudioSources` instead of the bin. */
export const isPrimaryMediaId = (mediaId: string): boolean =>
  mediaId === PRIMARY_MEDIA_ID ||
  mediaId === PRIMARY_MICROPHONE_MEDIA_ID ||
  mediaId === PRIMARY_SYSTEM_AUDIO_MEDIA_ID;
