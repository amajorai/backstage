// A style made from reference videos: the saved looks of today's presets
// (captions, layout, titles) plus rules for the pace, the zooms, the sound
// and the thumbnail. Saved as a preset entry (`edit-style-store.ts`), so only
// add optional fields. Pure types.

import type { CaptionStyle } from "@/studio/presets/caption-style";
import type { LayoutLook } from "@/studio/presets/layout-look";
import type { TitleStyle } from "@/studio/presets/title-style";
import type {
  ColourFinding,
  ThumbnailSubject,
  ThumbnailText,
} from "@/studio/references/types";

/** Why a part has its value, with the place it was seen. */
export interface StyleEvidence {
  /** One plain line, e.g. "24 cuts a minute in Launch video". */
  text: string;
  referenceId: string;
  atMs: number;
  /** Still in that reference's frames folder. */
  frame?: string;
}

/** One part of a style. Off: kept, but not applied. */
export interface StylePart<T> {
  on: boolean;
  value: T;
  evidence: StyleEvidence[];
  /**
   * The user set this part (by hand, from another style, or through an
   * agent): an update from the videos keeps it unless they say otherwise.
   */
  changed?: true;
}

export interface PaceRule {
  /** 0 leaves the cuts alone. */
  cutsPerMinute: number;
  /** Cuts inside the first 5 seconds. */
  hookCuts: number;
  /** Longer pauses in speech are shortened to this; null keeps every pause. */
  maxSilenceMs: number | null;
  /** Size of every second shot against the first, 1 (no change) to 1.5. */
  punchIn: number;
}

/** A layout that can leave the project's own camera and cursor as they are. */
export interface LayoutRule extends LayoutLook {
  keepCamera: boolean;
  keepCursor: boolean;
}

export interface TitleRule {
  look: TitleStyle;
  /** Starts the video with a title when it has none. */
  openingTitle: boolean;
  openingTitleMs: number;
  /** The opening title is written in capitals. */
  uppercase: boolean;
}

/** How the zooms of a video look. It changes zooms, it never adds any. */
export interface ZoomRule {
  /** How much closer a zoom goes: 1.2 is a fifth closer. */
  scale: number;
  /** How long a zoom takes to get there; short is a punch, long a slow push. */
  easeMs: number;
}

export interface SoundRule {
  /** How loud the voice is, LUFS. */
  loudness: number;
}

/** How a thumbnail looks. Applied to pictures, never to a video. */
export interface ThumbnailRule {
  colour: ColourFinding;
  /** Null when the thumbnails have no words; words of the user stay. */
  text: Omit<ThumbnailText, "share"> | null;
  /** Where the person or thing in front stands; null when nobody knows. */
  subject: ThumbnailSubject | null;
}

/** The parts that change a video. */
export const VIDEO_PART_KEYS = [
  "pace",
  "captions",
  "layout",
  "titles",
  "zooms",
  "sound",
] as const;
export const STYLE_PART_KEYS = [...VIDEO_PART_KEYS, "thumbnail"] as const;
export type StylePartKey = (typeof STYLE_PART_KEYS)[number];

export interface EditStyle {
  /** A part the references said nothing about is null. */
  pace: StylePart<PaceRule> | null;
  captions: StylePart<CaptionStyle> | null;
  layout: StylePart<LayoutRule> | null;
  titles: StylePart<TitleRule> | null;
  /** Missing in styles made before zooms and sound were measured. */
  zooms?: StylePart<ZoomRule> | null;
  sound?: StylePart<SoundRule> | null;
  /** Missing in styles made before thumbnails were measured. */
  thumbnail?: StylePart<ThumbnailRule> | null;
  /** The collection it was made from; null for one made by hand or imported. */
  collectionId: string | null;
}

/** One number of a style against the same number in an edit. */
export interface StyleCheck {
  part: StylePartKey;
  /** Stable id, e.g. "cutsPerMinute". */
  key: string;
  /** Plain words, e.g. "Cuts a minute". */
  label: string;
  /** Shown as written, e.g. "24". */
  target: string;
  actual: string;
  matches: boolean;
}
