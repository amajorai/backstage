// Limits and defaults of the studio data model, and the constructors of a
// fresh edit or blank project. Re-exported by `@/studio/types`.

import type {
  AudioSettings,
  CameraSettings,
  CaptionSettings,
  CursorSettings,
  FrameStyle,
  StudioProject,
  VideoEdit,
  ZoomSettings,
} from "@/studio/types/edit";
import type {
  ClipTransform,
  ColorAdjust,
  FilterSetting,
  ShapeKind,
  ShapeStyle,
  TextStyle,
} from "@/studio/types/timeline";

// v2 (local AI): `transcripts` on the project and `edit.captions`.
// v3 (standalone editor): media bin, multi-track timeline, blank projects.
export const STUDIO_PROJECT_SCHEMA_VERSION = 3;
export const CURSOR_TRACK_SCHEMA_VERSION = 1;

export const MIN_CLIP_SPEED = 0.25;
export const MAX_CLIP_SPEED = 8;
export const MIN_ZOOM_SCALE = 1;
export const MAX_ZOOM_SCALE = 5;
export const DEFAULT_ZOOM_SCALE = 2;
export const DEFAULT_ZOOM_EASE_MS = 450;

/** Loudest a segment plays (2 is +6 dB). */
export const MAX_VOLUME = 2;
/** Shortest piece of anything on the timeline, in output milliseconds. */
export const MIN_ITEM_MS = 100;
/** Length an image gets when it is put on the timeline. */
export const DEFAULT_IMAGE_DURATION_MS = 5000;
/** Length of a freeze frame. */
export const DEFAULT_FREEZE_DURATION_MS = 3000;
/** Length of a new text or shape. */
export const DEFAULT_TEXT_DURATION_MS = 3000;
/** Length of a new title. */
export const DEFAULT_TITLE_DURATION_MS = 4000;
export const DEFAULT_TRANSITION_MS = 500;
export const MIN_TRANSITION_MS = 100;
export const MAX_TRANSITION_MS = 3000;
export const DEFAULT_ITEM_ANIMATION_MS = 400;
/** Overlay pictures start at this fraction of the contained size. */
export const DEFAULT_OVERLAY_SCALE = 0.5;
export const MIN_TRANSFORM_SCALE = 0.05;
export const MAX_TRANSFORM_SCALE = 10;

export const DEFAULT_FRAME_STYLE: FrameStyle = {
  aspect: "auto",
  background: { type: "gradient", from: "#5c0a1c", to: "#c21a34", angle: 160 },
  padding: 0.06,
  radius: 0.03,
  shadow: 0.6,
};

/** A blank project fills the whole frame, like a classic video editor. */
export const BLANK_FRAME_STYLE: FrameStyle = {
  aspect: "auto",
  background: { type: "color", color: "#000000" },
  padding: 0,
  radius: 0,
  shadow: 0,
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

/** Limits of the caption look, used by the sanitizer and the sliders. */
export const CAPTION_LIMITS = {
  entranceMs: { min: 60, max: 800 },
  activeScale: { min: 1, max: 1.5 },
  upcomingOpacity: { min: 0, max: 1 },
  weight: { min: 100, max: 900 },
  strokeWidth: { min: 0, max: 0.2 },
  shadow: { min: 0, max: 1 },
  plateOpacity: { min: 0, max: 1 },
} as const;

/** The look captions had before styles existed: a dark plate, white bold text. */
export const DEFAULT_CAPTION_SETTINGS: CaptionSettings = {
  enabled: false,
  position: "bottom",
  size: 0.05,
  maxWordsPerLine: 6,
  reveal: "line",
  entrance: "none",
  entranceMs: 220,
  highlight: "none",
  activeScale: 1,
  upcomingOpacity: 1,
  font: "system",
  weight: 700,
  uppercase: false,
  textColor: "#ffffff",
  highlightColor: "#facc15",
  strokeColor: "#000000",
  strokeWidth: 0,
  shadow: 0,
  plateColor: "#000000",
  plateOpacity: 0.62,
};

export const DEFAULT_TRANSFORM: ClipTransform = {
  x: 0.5,
  y: 0.5,
  scale: 1,
  rotation: 0,
  opacity: 1,
};

export const DEFAULT_COLOR_ADJUST: ColorAdjust = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  hue: 0,
  blur: 0,
};

export const DEFAULT_FILTER: FilterSetting = { preset: "none", intensity: 1 };

/**
 * Fonts every Backstage install can draw; the text inspector offers these.
 * The first six ship with the app (`lib/title-fonts.ts`), the rest are
 * fonts of the operating system.
 */
export const TEXT_FONT_FAMILIES = [
  "Inter",
  "Montserrat",
  "Nunito",
  "Playfair Display",
  "Bebas Neue",
  "Anton",
  "Arial",
  "Georgia",
  "Times New Roman",
  "Courier New",
  "Verdana",
  "Trebuchet MS",
  "Impact",
] as const;

export const DEFAULT_TEXT_STYLE: TextStyle = {
  content: "Your text",
  fontFamily: "Inter",
  fontSize: 0.08,
  fontWeight: 700,
  italic: false,
  color: "#ffffff",
  align: "center",
  lineHeight: 1.2,
  letterSpacing: 0,
  strokeColor: "#000000",
  strokeWidth: 0,
  background: null,
  shadow: true,
};

/** A new shape of each kind: a framed box, a circle, a pointing arrow, a line. */
export const defaultShapeStyle = (kind: ShapeKind): ShapeStyle => {
  const isStroke = kind === "arrow" || kind === "line";
  return {
    kind,
    width: kind === "ellipse" ? 0.18 : 0.3,
    height: isStroke ? 0.02 : 0.32,
    fill: isStroke ? null : "#ffffff33",
    stroke: "#ffffff",
    strokeWidth: 0.006,
    cornerRadius: kind === "rectangle" ? 0.1 : 0,
  };
};

const baseEdit = (frame: FrameStyle): VideoEdit => ({
  frame: { ...frame, background: { ...frame.background } },
  clips: [],
  zoom: { ...DEFAULT_ZOOM_SETTINGS },
  zooms: [],
  cursor: { ...DEFAULT_CURSOR_SETTINGS },
  camera: { ...DEFAULT_CAMERA_SETTINGS },
  audio: { ...DEFAULT_AUDIO_SETTINGS },
  captions: { ...DEFAULT_CAPTION_SETTINGS },
  media: [],
  tracks: [],
  mainTrack: {},
});

/** The edit of a fresh recording: one clip over the whole recording. */
export const createDefaultEdit = (durationMs: number): VideoEdit => ({
  ...baseEdit(DEFAULT_FRAME_STYLE),
  clips: [
    {
      id: crypto.randomUUID(),
      sourceStart: 0,
      sourceEnd: Math.max(0, durationMs),
      speed: 1,
    },
  ],
});

/** The edit of "New video": an empty timeline in a plain black frame. */
export const createBlankEdit = (): VideoEdit => baseEdit(BLANK_FRAME_STYLE);

export interface BlankProjectInput {
  /** Also the name of the project folder. */
  id: string;
  name: string;
  now: Date;
}

/** A project without a recording: everything in it comes from the media bin. */
export const createBlankProject = (input: BlankProjectInput): StudioProject => {
  const createdAt = input.now.toISOString();
  return {
    schemaVersion: STUDIO_PROJECT_SCHEMA_VERSION,
    id: input.id,
    name: input.name,
    createdAt,
    updatedAt: createdAt,
    kind: "blank",
    sources: {},
    edit: createBlankEdit(),
    transcripts: [],
  };
};
