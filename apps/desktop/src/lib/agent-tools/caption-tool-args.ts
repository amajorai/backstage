// The caption look an agent asked for in `backstage_add_captions`, as a patch
// of the caption settings. Values of the wrong type or outside a choice list
// are left out (the setting keeps its value); numbers are clamped later by
// `sanitizeCaptionSettings`, like every other caption change.

import { readHexColor } from "@/lib/presets/sanitize-fields";
import {
  CAPTION_ENTRANCES,
  CAPTION_FONTS,
  CAPTION_HIGHLIGHTS,
  CAPTION_POSITIONS,
  CAPTION_REVEALS,
} from "@/studio/lib/caption-settings";
import type { CaptionSettings } from "@/studio/types";
import { bool, num, str, type ToolArgs } from "./types";

const CHOICES = {
  position: CAPTION_POSITIONS,
  reveal: CAPTION_REVEALS,
  entrance: CAPTION_ENTRANCES,
  highlight: CAPTION_HIGHLIGHTS,
  font: CAPTION_FONTS,
} as const satisfies Partial<Record<keyof CaptionSettings, readonly string[]>>;

const NUMBERS = [
  "size",
  "maxWordsPerLine",
  "entranceMs",
  "activeScale",
  "upcomingOpacity",
  "weight",
  "strokeWidth",
  "shadow",
  "plateOpacity",
] as const satisfies readonly (keyof CaptionSettings)[];

const COLORS = [
  "textColor",
  "highlightColor",
  "strokeColor",
  "plateColor",
] as const satisfies readonly (keyof CaptionSettings)[];

/** The caption settings named in `args`; `enabled` defaults to true. */
export const captionPatchFromArgs = (
  args: ToolArgs
): Partial<CaptionSettings> => {
  const patch: Record<string, unknown> = {
    enabled: bool(args, "enabled") ?? true,
  };
  for (const [key, choices] of Object.entries(CHOICES)) {
    const value = str(args, key);
    if (value !== undefined && (choices as readonly string[]).includes(value)) {
      patch[key] = value;
    }
  }
  for (const key of NUMBERS) {
    const value = num(args, key);
    if (value !== undefined) {
      patch[key] = value;
    }
  }
  for (const key of COLORS) {
    const value = readHexColor(str(args, key), "");
    if (value) {
      patch[key] = value;
    }
  }
  const uppercase = bool(args, "uppercase");
  if (uppercase !== undefined) {
    patch.uppercase = uppercase;
  }
  return patch as Partial<CaptionSettings>;
};
