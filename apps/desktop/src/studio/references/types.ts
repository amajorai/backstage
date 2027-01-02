// Videos the user likes, and what Backstage measured in them. A collection
// is a named preset entry (`references-store.ts`) in `presets.json`, so its
// shape is versioned there: only add optional fields. Nothing of a video is
// kept beyond numbers, colours and a few small still frames, which sit in
// `<appData>/references/<reference id>/frames/`.
//
// Times are milliseconds from the start of the video.

import type {
  CameraCorner,
  CaptionPosition,
  CaptionReveal,
} from "@/studio/types";

/** A place in a video a finding comes from. */
export interface Moment {
  atMs: number;
  /** File name of the still in the reference's frames folder. */
  frame?: string;
}

/** One finding: what was measured, how sure it is, and where it was seen. */
export interface Measured<T> {
  value: T;
  /** 0 (a guess) to 1 (certain). Below `MIN_CONFIDENCE` a style leaves it out. */
  confidence: number;
  moments: Moment[];
}

export const MIN_CONFIDENCE = 0.4;

/** The first seconds of a video, measured on their own. */
export const HOOK_MS = 5000;

export interface PaceNumbers {
  cutsPerMinute: number;
  averageShotMs: number;
  medianShotMs: number;
  longestShotMs: number;
  /** Cuts inside the first `HOOK_MS`. */
  hookCuts: number;
  /** The longest pause in speech the video leaves in; null without sound. */
  longestSilenceMs: number | null;
  /** Share of the video that is silent, 0 to 1; null without sound. */
  silenceShare: number | null;
}

/** Words burned into the picture that follow the speech. */
export interface CaptionFinding {
  position: CaptionPosition;
  /** Centre of the captions, fraction of the frame height. */
  centerY: number;
  /** Letter height as `CaptionSettings.size`: fraction of the shorter side. */
  size: number;
  wordsPerLine: number;
  reveal: CaptionReveal;
  uppercase: boolean;
  /** `#rrggbb`. */
  textColor: string;
  /** Colour of the word being said; null when no word stands out. */
  highlightColor: string | null;
  /** The word being said sits on a coloured box. */
  highlightBox: boolean;
  /** Outline of the letters; null for none. */
  strokeColor: string | null;
  plateColor: string | null;
  plateOpacity: number;
  /** Letters are heavy (700 and up). */
  bold: boolean;
  /** Share of the video with captions, 0 to 1. */
  coverage: number;
}

/** A title or lower third: words that stay while the speech goes on. */
export interface TitleFinding {
  /** Centre, fractions of the frame. */
  x: number;
  y: number;
  /** Letter height, fraction of the shorter side. */
  size: number;
  uppercase: boolean;
  bold: boolean;
  textColor: string;
  plateColor: string | null;
  /** How long it stays. */
  durationMs: number;
  /** It shows inside the first `HOOK_MS`. */
  opening: boolean;
}

export interface LayoutFinding {
  aspect: "16:9" | "9:16" | "1:1" | "4:5" | "4:3" | "auto";
  /** A still border around the moving picture, as `FrameStyle.padding`. */
  padding: number;
  /** As `FrameStyle.radius`. */
  radius: number;
  background:
    | { type: "none" }
    | { type: "color"; color: string }
    | { type: "gradient"; from: string; to: string; angle: number };
  /** A small camera picture over the video; null when none was seen. */
  camera: {
    shape: "circle" | "rounded" | "square";
    size: number;
    corner: CameraCorner;
  } | null;
}

export interface ColourFinding {
  /** Averages, 0 to 1. */
  brightness: number;
  contrast: number;
  saturation: number;
  /** -1 (cool) to 1 (warm). */
  warmth: number;
  /** Most used colours, `#rrggbb`, most used first, at most 5. */
  palette: string[];
}

export interface SoundFinding {
  /** Integrated loudness, LUFS. */
  loudness: number | null;
  loudnessRange: number | null;
}

/** Zooms inside a shot. A jump to a closer picture is a cut, not a zoom. */
export interface ZoomFinding {
  zoomsPerMinute: number;
  /** A short punch, or a push of more than a second and a half. */
  kind: "quick" | "slow";
  /** How much larger the picture gets: 1.2 is a fifth closer. */
  strength: number;
  /** How long it takes to get there. */
  durationMs: number;
}

/** Everything measured in one video. Null parts were looked for and not found. */
export interface ReferenceMeasurement {
  /** Raised when the measuring gets better, so older ones can be read again. */
  measureVersion: number;
  durationMs: number;
  width: number;
  height: number;
  pace: Measured<PaceNumbers> | null;
  captions: Measured<CaptionFinding> | null;
  titles: Measured<TitleFinding>[];
  layout: Measured<LayoutFinding> | null;
  colour: Measured<ColourFinding> | null;
  sound: Measured<SoundFinding> | null;
  /** Missing when the video was read before Backstage looked for zooms. */
  zooms?: Measured<ZoomFinding> | null;
}

/** All the words in a thumbnail together. Sizes and places are fractions. */
export interface ThumbnailText {
  words: number;
  /** Share of the picture the lines of words cover. */
  share: number;
  /** Centre of the largest words. */
  x: number;
  y: number;
  /** Letter height of the largest words over the shorter side. */
  size: number;
  /** `#rrggbb`. */
  textColor: string;
  strokeColor: string | null;
  plateColor: string | null;
  uppercase: boolean;
  bold: boolean;
}

/** The person or thing in front: its centre and size, fractions. */
export interface ThumbnailSubject {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ThumbnailFinding {
  colour: ColourFinding;
  /** Null when there are no words in the picture. */
  text: ThumbnailText | null;
  /** Null when nothing stands in front, missing when nobody looked. */
  subject?: ThumbnailSubject | null;
}

/** The picture itself is never kept, only what was measured in it. */
export interface ReferenceThumbnail {
  /** The picture of the YouTube link, or one the user picked. */
  from: "link" | "picture";
  found: Measured<ThumbnailFinding>;
}

/**
 * `waiting` and `reading` go on by themselves after a restart; `failed`
 * keeps `problem`, in words the user can act on.
 */
export type ReferenceStatus = "waiting" | "reading" | "ready" | "failed";

/** A video file on this computer, measured here. */
export interface FileSource {
  type: "file";
  path: string;
}

/**
 * A link. With a `videoId` it is a YouTube video, which Gemini can watch once
 * the user agreed. Without one it is another site: Backstage downloads no
 * videos, so it waits until the user adds the file.
 */
export interface LinkSource {
  type: "link";
  url: string;
  videoId?: string;
}

export type ReferenceSource = FileSource | LinkSource;

export interface VideoReference {
  id: string;
  /** Name shown to the user: the file name without its ending. */
  title: string;
  source: ReferenceSource;
  addedAt: string;
  status: ReferenceStatus;
  problem?: string;
  durationMs?: number;
  /** Still shown in the library, a file name in the frames folder. */
  poster?: string;
  measurement?: ReferenceMeasurement;
  /** Apart from the measurement: a video nobody read yet can have one. */
  thumbnail?: ReferenceThumbnail;
}

/** The value of one collection; its id and name are the preset's. */
export interface ReferenceCollection {
  references: VideoReference[];
}
