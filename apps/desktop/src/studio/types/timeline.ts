// The multi-track timeline of schema 3. Re-exported by `@/studio/types`.
//
// - The MAIN track is `VideoEdit.clips`: magnetic, clips play one after the
//   other with no gaps. A v2 clip (no `mediaId`) is a piece of the recording,
//   so every v2 project is already a valid schema 3 timeline.
// - OVERLAY and AUDIO tracks are `VideoEdit.tracks`: items sit at a free
//   output time (`start`) and never overlap inside one track.
//
// Time units are milliseconds. "Source time" is the clock of the media a
// segment shows (for the recording: time since the recording started);
// "output time" is the position in the edited video.

/** Fractions of the media's width (left, right) or height (top, bottom) cut away. */
export interface CropInsets {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Where a picture sits in the output frame. The identity (`DEFAULT_TRANSFORM`)
 * draws it at its base rectangle: the framed video rectangle for main-track
 * clips, the media contained in the frame for overlays.
 */
export interface ClipTransform {
  /** Centre, as a fraction of the output frame's width (0.5 is the middle). */
  x: number;
  /** Centre, as a fraction of the output frame's height (0.5 is the middle). */
  y: number;
  /** Size relative to the base rectangle, 0.05 to 10. */
  scale: number;
  /** Degrees, clockwise. */
  rotation: number;
  /** 0 (invisible) to 1. */
  opacity: number;
  crop?: CropInsets;
  flipX?: boolean;
  flipY?: boolean;
}

/**
 * Colour adjustments, drawn with the canvas `filter` so the preview and the
 * export match. 0 everywhere is "no change".
 */
export interface ColorAdjust {
  /** -1 to 1, drawn as `brightness(1 + v)`. */
  brightness: number;
  /** -1 to 1, drawn as `contrast(1 + v)`. */
  contrast: number;
  /** -1 to 1, drawn as `saturate(1 + v)`. */
  saturation: number;
  /** -180 to 180 degrees, drawn as `hue-rotate`. */
  hue: number;
  /** 0 to 1; 1 blurs by 2% of the output frame's shorter side. */
  blur: number;
}

export type FilterPresetId =
  | "none"
  | "mono"
  | "sepia"
  | "vivid"
  | "warm"
  | "cool"
  | "fade"
  | "noir"
  | "vintage"
  | "dramatic";

export interface FilterSetting {
  preset: FilterPresetId;
  /** 0 to 1: how strongly the preset is applied. */
  intensity: number;
}

export type TransitionType =
  | "crossfade"
  | "dip-black"
  | "dip-white"
  | "slide-left"
  | "slide-right"
  | "slide-up"
  | "slide-down"
  | "wipe-left"
  | "wipe-right"
  | "zoom";

/**
 * A transition from the previous main-track clip into this one, centred on
 * the cut: it starts `durationMs / 2` before the cut and ends as long after.
 * The timeline does not get shorter; the outgoing clip plays on past its out
 * point and the incoming one starts before its in point (frames past the end
 * of the media hold the last frame).
 */
export interface Transition {
  type: TransitionType;
  durationMs: number;
}

/** What main-track clips and media items on other tracks share: a piece of one media file. */
export interface MediaSegment {
  /**
   * The media shown: a `MediaAsset` id or one of the `PRIMARY_*` ids. Absent
   * on a main-track clip means the recording's picture (`PRIMARY_MEDIA_ID`),
   * which is how every v2 clip is stored.
   */
  mediaId?: string;
  /**
   * Source range shown. For a still (an image, or `freezeAtMs` set) only its
   * length counts: `sourceStart` is 0 and `sourceEnd` is the shown duration.
   */
  sourceStart: number;
  sourceEnd: number;
  /** Playback rate, `MIN_CLIP_SPEED` to `MAX_CLIP_SPEED`. Always 1 for a still. */
  speed: number;
  /** Freeze frame: shows the media frame at this source time for the whole segment. */
  freezeAtMs?: number;
  /** Plays the range backwards (from the reversed copy of the media), silent. */
  reversed?: boolean;
  /** Loudness, 0 to `MAX_VOLUME`. Absent means 1. */
  volume?: number;
  muted?: boolean;
  /** Audio fade at the start, output milliseconds. */
  fadeInMs?: number;
  /** Audio fade at the end, output milliseconds. */
  fadeOutMs?: number;
  /** The sound was moved to an audio track ("Detach audio"); this segment plays none. */
  audioDetached?: boolean;
  transform?: ClipTransform;
  adjust?: ColorAdjust;
  filter?: FilterSetting;
}

/** A main-track clip. Clips play in array order with no gap between them. */
export interface Clip extends MediaSegment {
  id: string;
  /** Transition from the previous clip into this one. Ignored on the first clip. */
  transitionIn?: Transition;
}

export type ItemAnimationType =
  | "fade"
  | "slide-up"
  | "slide-down"
  | "slide-left"
  | "slide-right"
  | "zoom-in"
  | "zoom-out"
  | "pop"
  | "typewriter";

/** Entry or exit animation of an overlay item. `typewriter` is for text only. */
export interface ItemAnimation {
  type: ItemAnimationType;
  durationMs: number;
}

/** Placement shared by every item on an overlay or audio track. */
export interface ItemTiming {
  id: string;
  /** Output time of the first frame. */
  start: number;
  animationIn?: ItemAnimation;
  animationOut?: ItemAnimation;
}

/** Video, image or audio on an overlay or audio track. */
export interface MediaItem extends MediaSegment, ItemTiming {
  type: "media";
  mediaId: string;
}

export type TextAlign = "left" | "center" | "right";

export interface TextBackground {
  color: string;
  /** 0 to 1. */
  opacity: number;
  /** Space around the text, as a fraction of the font size. */
  padding: number;
  /** Corner radius, as a fraction of the font size. */
  radius: number;
}

/**
 * How the lines after the first are drawn (a name over a role in a lower
 * third). Absent: every line looks like the first.
 */
export interface TextSubline {
  /** Size relative to the first line, 0.3 to 1. */
  scale: number;
  color: string;
  /** 100 to 900. */
  fontWeight: number;
}

/** A full-frame tint drawn under the text (an end card). */
export interface TextBackdrop {
  color: string;
  /** 0 to 1. */
  opacity: number;
}

export interface TextStyle {
  /** The text; `\n` starts a new line. */
  content: string;
  /** A CSS font family from `TEXT_FONT_FAMILIES`. */
  fontFamily: string;
  /** Text height as a fraction of the output frame's shorter side. */
  fontSize: number;
  /** 100 to 900. */
  fontWeight: number;
  italic: boolean;
  color: string;
  align: TextAlign;
  /** Line distance as a multiple of the font size. */
  lineHeight: number;
  /** Extra space between letters, as a fraction of the font size. */
  letterSpacing: number;
  strokeColor: string;
  /** Outline width as a fraction of the font size; 0 draws no outline. */
  strokeWidth: number;
  background: TextBackground | null;
  /** Soft drop shadow under the letters. */
  shadow: boolean;
  /** Style of the lines after the first; absent or null: same as the first. */
  subline?: TextSubline | null;
  /** Colour of a bar along the start edge of the text; absent or null: none. */
  accentColor?: string | null;
  /** Full-frame tint under the text; absent or null: none. */
  backdrop?: TextBackdrop | null;
}

export interface TextItem extends ItemTiming {
  type: "text";
  durationMs: number;
  text: TextStyle;
  /** Position, scale (of the font size), rotation and opacity. */
  transform?: ClipTransform;
}

export type ShapeKind = "rectangle" | "ellipse" | "arrow" | "line";

export interface ShapeStyle {
  kind: ShapeKind;
  /** Size as fractions of the output frame's width and height, before `transform.scale`. */
  width: number;
  height: number;
  /** Fill colour, or null for none (lines and arrows are never filled). */
  fill: string | null;
  /** Outline colour, or null for none. */
  stroke: string | null;
  /** Outline width as a fraction of the output frame's shorter side. */
  strokeWidth: number;
  /** Rectangle corner radius as a fraction of the shape's shorter side, 0 to 0.5. */
  cornerRadius: number;
}

export interface ShapeItem extends ItemTiming {
  type: "shape";
  durationMs: number;
  shape: ShapeStyle;
  transform?: ClipTransform;
}

export type TrackItem = MediaItem | TextItem | ShapeItem;

export interface TrackFlags {
  /** Plays no sound. */
  muted?: boolean;
  /** Cannot be edited; ripple edits leave it alone. */
  locked?: boolean;
  /** Draws nothing (overlay tracks). */
  hidden?: boolean;
}

/**
 * Flags of the main track. Its sound and the zooms have lanes of their own
 * on the timeline, each with its own lock.
 */
export interface MainTrackFlags extends TrackFlags {
  /** The clips' sound (volume, mute, fades) cannot be edited. */
  audioLocked?: boolean;
  /** The zoom segments cannot be added, changed or deleted. */
  zoomsLocked?: boolean;
}

/**
 * "overlay" holds pictures drawn over the main track (video, image, text,
 * shapes); "audio" holds sound only (music, effects, voice-over, detached
 * audio).
 */
export type TrackKind = "overlay" | "audio";

export interface Track extends TrackFlags {
  id: string;
  kind: TrackKind;
  /** Name shown in the track header; the UI numbers unnamed tracks. */
  name?: string;
  /** Sorted by `start`, never overlapping. */
  items: TrackItem[];
}
