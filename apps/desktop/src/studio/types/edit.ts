// Edit settings and the project file. Re-exported by `@/studio/types`.

import type {
  MediaAsset,
  StudioSources,
  VideoTrackSource,
} from "@/studio/types/media";
import type { Clip, MainTrackFlags, Track } from "@/studio/types/timeline";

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
  /**
   * Put there by a style as a closer shot (`presets/edit-style/pace.ts`):
   * applying a style again replaces it, and the camera bubble keeps its
   * size. Gone once the user changes the zoom.
   */
  fromStyle?: true;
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
  /**
   * Output frame shape. "auto" takes the recording's shape, or in a project
   * without one the shape of the first picture on the main track (16:9 when
   * there is none).
   */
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

/** Levels of the recording's own sound (microphone, system audio, the display file's sound). */
export interface AudioSettings {
  microphoneGain: number;
  systemGain: number;
  /** Silences the recording's own sound. Media from the bin keeps playing. */
  muted: boolean;
}

export interface ZoomSettings {
  /** Master switch: off renders every frame at scale 1. */
  enabled: boolean;
  /** How quickly the view follows the cursor inside a zoom, 0 (locked) to 1 (tight). */
  followCursor: number;
}

export type CaptionPosition = "bottom" | "middle" | "top";

/**
 * How the words of a line come in: the whole line at once, one word at a
 * time (each replaces the last), or word by word with the earlier words
 * kept on screen.
 */
export type CaptionReveal = "line" | "word" | "build";

/**
 * How the words stand out as they are said: not at all, the word being said
 * in its own colour, every word said so far in that colour (karaoke), or the
 * word being said on a coloured box.
 */
export type CaptionHighlight = "none" | "color" | "spoken" | "box";

/** The animation a word (or the whole line, for a "line" reveal) comes in with. */
export type CaptionEntrance = "none" | "pop" | "fade" | "rise" | "bounce";

/** Typefaces bundled with the app (`studio/lib/caption-fonts.ts`). */
export type CaptionFont =
  | "system"
  | "inter"
  | "montserrat"
  | "nunito"
  | "playfair"
  | "bebas"
  | "anton"
  | "mono";

export interface CaptionSettings {
  /** Draw captions from the transcript in the preview and the export. */
  enabled: boolean;
  position: CaptionPosition;
  /** Text height as a fraction of the shorter output side, 0.02 to 0.12. */
  size: number;
  /** Most words on one caption line, 1 to 12. */
  maxWordsPerLine: number;
  reveal: CaptionReveal;
  entrance: CaptionEntrance;
  /** Length of the entrance animation (ms), 60 to 800. */
  entranceMs: number;
  highlight: CaptionHighlight;
  /** Size of the word being spoken against the others, 1 to 1.5. */
  activeScale: number;
  /** Opacity of the words not spoken yet, for a "line" reveal, 0 to 1. */
  upcomingOpacity: number;
  font: CaptionFont;
  /** CSS font weight, 100 to 900 (fonts with one weight ignore it). */
  weight: number;
  uppercase: boolean;
  /** `#rrggbb` colours. */
  textColor: string;
  /** Text of the spoken word ("color") or its box ("box"). */
  highlightColor: string;
  strokeColor: string;
  /** Outline width as a fraction of the text height, 0 to 0.2. 0 is none. */
  strokeWidth: number;
  /** Drop shadow strength, 0 to 1. */
  shadow: number;
  plateColor: string;
  /** Opacity of the plate behind the text, 0 (no plate) to 1. */
  plateOpacity: number;
  /**
   * Transcript words whose text was corrected by hand, shown in the
   * transcript and in the captions. Absent means none. Part of the edit, so
   * a correction is an undo step and merges word by word in a session.
   */
  wordFixes?: WordFixes;
}

/**
 * Corrected text of transcript words, keyed by `"<start>:<end>"` (the word's
 * source times, `wordKey` in `ai/word-edits.ts`).
 */
export type WordFixes = Record<string, string>;

export interface VideoEdit {
  frame: FrameStyle;
  /** The main track (see `types/timeline.ts`). Empty in a fresh blank project. */
  clips: Clip[];
  zoom: ZoomSettings;
  /** Zooms of the recording, in its source time. */
  zooms: ZoomSegment[];
  cursor: CursorSettings;
  camera: CameraSettings;
  audio: AudioSettings;
  captions: CaptionSettings;
  /**
   * Media bin (schema 3). Part of the edit so importing and removing media
   * are undo steps together with the clips that use it. Every read fills it.
   */
  media?: MediaAsset[];
  /**
   * Overlay and audio tracks (schema 3). Overlay tracks are drawn in array
   * order, the first one just above the main track. Every read fills it.
   */
  tracks?: Track[];
  /** Mute, lock and hide of the main track (schema 3). */
  mainTrack?: MainTrackFlags;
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

/**
 * How the project began: a recording, a video imported as a project (v2
 * "Import video"), or "New video" with nothing in it (schema 3).
 */
export type StudioProjectKind = "recording" | "imported" | "blank";

export interface StudioProject {
  schemaVersion: number;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  kind: StudioProjectKind;
  sources: StudioSources;
  edit: VideoEdit;
  /**
   * Transcripts made on this PC, at most one per audio source. Optional so
   * code that creates a project need not know about it; every read fills it.
   */
  transcripts?: Transcript[];
  /**
   * The image design this video is the timeline of (the gallery id of the
   * design). Set when a design opens on the timeline or a video opens as an
   * image; absent on every other project.
   */
  designId?: string;
  /**
   * The edit before a change made while the video was closed (see
   * `lib/saved-undo.ts`). The open editor takes it as its first undo step.
   */
  savedUndo?: SavedUndo;
}

export interface SavedUndo {
  /** The schema `edit` was written in; the project's own may be newer. */
  schemaVersion: number;
  edit: VideoEdit;
  /** Names the change, e.g. "Apply style". */
  label: string;
}

/**
 * A project with a recording: every v1 and v2 project, and every schema 3
 * project except a blank one. The video editor, the preview and the export
 * are built on the recording's picture and clock, so they take only these;
 * `hasRecording` tells them apart.
 */
export interface RecordingProject extends StudioProject {
  sources: StudioSources & { display: VideoTrackSource };
}

export const hasRecording = (
  project: StudioProject
): project is RecordingProject => project.sources.display !== undefined;
