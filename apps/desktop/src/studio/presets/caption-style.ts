// The style part of the caption settings, which a caption style preset
// carries: where the lines sit, how big they are, how many words one line
// holds, how the words come in and how they look. Whether captions are on
// and the corrected words stay with the video. Pure.

import { isPlainObject } from "@/lib/presets/sanitize-fields";
import { sanitizeCaptionSettings } from "@/studio/lib/caption-settings";
import { formatPercent } from "@/studio/lib/format";
import type { CaptionSettings, VideoEdit } from "@/studio/types";

export type CaptionStyle = Omit<CaptionSettings, "enabled" | "wordFixes">;

/**
 * 1: position, size and words per line.
 * 2: reveal, animation, font, colours, outline, shadow and plate. A version
 *    1 preset reads the defaults for them, which is the look it always had.
 */
export const CAPTION_STYLE_PRESET_SCHEMA_VERSION = 2;

/** The style keys, in the order presets store them. */
export const CAPTION_STYLE_KEYS = [
  "position",
  "size",
  "maxWordsPerLine",
  "reveal",
  "entrance",
  "entranceMs",
  "highlight",
  "activeScale",
  "upcomingOpacity",
  "font",
  "weight",
  "uppercase",
  "textColor",
  "highlightColor",
  "strokeColor",
  "strokeWidth",
  "shadow",
  "plateColor",
  "plateOpacity",
] as const satisfies readonly (keyof CaptionStyle)[];

/** The style fields of full caption settings, nothing else. */
export const pickCaptionStyle = (settings: CaptionSettings): CaptionStyle => {
  const style = {} as Record<keyof CaptionStyle, unknown>;
  for (const key of CAPTION_STYLE_KEYS) {
    style[key] = settings[key];
  }
  return style as CaptionStyle;
};

export const captureCaptionStyle = (edit: VideoEdit): CaptionStyle =>
  pickCaptionStyle(sanitizeCaptionSettings(edit.captions));

/** The edit with the caption style; `enabled` and the words are kept. */
export const applyCaptionStyle = (
  edit: VideoEdit,
  style: CaptionStyle
): VideoEdit => ({
  ...edit,
  captions: sanitizeCaptionSettings({ ...edit.captions, ...style }),
});

/**
 * A stored caption style inside the caption limits (the same rules as the
 * Captions section), a damaged or missing field read as its default. Null
 * when the value is not an object.
 */
export const sanitizeCaptionStyle = (value: unknown): CaptionStyle | null => {
  if (!isPlainObject(value)) {
    return null;
  }
  return pickCaptionStyle(
    sanitizeCaptionSettings(value as Partial<CaptionSettings>)
  );
};

const POSITION_WORDS: Record<CaptionStyle["position"], string> = {
  bottom: "Bottom",
  middle: "Middle",
  top: "Top",
};

export const REVEAL_WORDS: Record<CaptionStyle["reveal"], string> = {
  line: "Whole line",
  word: "One word",
  build: "Word by word",
};

export const ENTRANCE_WORDS: Record<CaptionStyle["entrance"], string> = {
  none: "None",
  pop: "Pop",
  fade: "Fade",
  rise: "Rise",
  bounce: "Bounce",
};

export const HIGHLIGHT_WORDS: Record<CaptionStyle["highlight"], string> = {
  none: "None",
  color: "Word",
  spoken: "Karaoke",
  box: "Box",
};

/**
 * One line under the preset's name, in the Captions section's terms, for
 * example "Word by word, pop, bottom, size 5%".
 */
export const describeCaptionStyle = (style: CaptionStyle): string => {
  const parts: string[] = [REVEAL_WORDS[style.reveal]];
  if (style.entrance !== "none") {
    parts.push(ENTRANCE_WORDS[style.entrance].toLowerCase());
  }
  if (style.highlight !== "none") {
    parts.push(`${HIGHLIGHT_WORDS[style.highlight].toLowerCase()} highlight`);
  }
  parts.push(POSITION_WORDS[style.position].toLowerCase());
  parts.push(`size ${formatPercent(style.size)}`);
  if (style.reveal !== "word") {
    parts.push(
      style.maxWordsPerLine === 1 ? "1 word" : `${style.maxWordsPerLine} words`
    );
  }
  return parts.join(", ");
};
