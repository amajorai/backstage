// The style part of the caption settings, which a caption style preset
// carries: where the lines sit, how big they are and how many words one line
// holds. Whether captions are on stays with the video. Pure.

import { isPlainObject } from "@/lib/presets/sanitize-fields";
import { sanitizeCaptionSettings } from "@/studio/lib/caption-settings";
import { formatPercent } from "@/studio/lib/format";
import type { CaptionSettings, VideoEdit } from "@/studio/types";

export type CaptionStyle = Pick<
  CaptionSettings,
  "position" | "size" | "maxWordsPerLine"
>;

export const CAPTION_STYLE_PRESET_SCHEMA_VERSION = 1;

export const captureCaptionStyle = (edit: VideoEdit): CaptionStyle => ({
  position: edit.captions.position,
  size: edit.captions.size,
  maxWordsPerLine: edit.captions.maxWordsPerLine,
});

/** The edit with the caption style; `enabled` and the words are kept. */
export const applyCaptionStyle = (
  edit: VideoEdit,
  style: CaptionStyle
): VideoEdit => ({
  ...edit,
  captions: sanitizeCaptionSettings({
    ...edit.captions,
    position: style.position,
    size: style.size,
    maxWordsPerLine: style.maxWordsPerLine,
  }),
});

/**
 * A stored caption style inside the caption limits (the same rules as the
 * Captions section), a damaged field read as its default. Null when the
 * value is not an object.
 */
export const sanitizeCaptionStyle = (value: unknown): CaptionStyle | null => {
  if (!isPlainObject(value)) {
    return null;
  }
  const settings = sanitizeCaptionSettings(value as Partial<CaptionSettings>);
  return {
    position: settings.position,
    size: settings.size,
    maxWordsPerLine: settings.maxWordsPerLine,
  };
};

const POSITION_WORDS: Record<CaptionStyle["position"], string> = {
  bottom: "Bottom",
  middle: "Middle",
  top: "Top",
};

/**
 * One line under the preset's name, in the Captions section's terms, for
 * example "Bottom, size 5%, 7 words".
 */
export const describeCaptionStyle = (style: CaptionStyle): string => {
  const words =
    style.maxWordsPerLine === 1 ? "1 word" : `${style.maxWordsPerLine} words`;
  return `${POSITION_WORDS[style.position]}, size ${formatPercent(style.size)}, ${words}`;
};
