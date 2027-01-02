// A style made from reference videos: the saved looks of today's presets
// (captions, layout, titles) plus rules for the pace. Saved as a preset
// entry (`edit-style-store.ts`), so only add optional fields. Pure types.

import type { CaptionStyle } from "@/studio/presets/caption-style";
import type { LayoutLook } from "@/studio/presets/layout-look";
import type { TitleStyle } from "@/studio/presets/title-style";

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

export const STYLE_PART_KEYS = [
  "pace",
  "captions",
  "layout",
  "titles",
] as const;
export type StylePartKey = (typeof STYLE_PART_KEYS)[number];

export interface EditStyle {
  /** A part the references said nothing about is null. */
  pace: StylePart<PaceRule> | null;
  captions: StylePart<CaptionStyle> | null;
  layout: StylePart<LayoutRule> | null;
  titles: StylePart<TitleRule> | null;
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
