// A style as a file, to keep or to give to someone else. It carries the look
// and the rules only: not which videos it came from, and no picture that
// lives on this computer. Pure.

import { isPlainObject, readString } from "@/lib/presets/sanitize-fields";
import {
  EDIT_STYLE_SCHEMA_VERSION,
  sanitizeEditStyle,
} from "@/studio/presets/edit-style/sanitize";
import type {
  EditStyle,
  LayoutRule,
  StylePart,
} from "@/studio/presets/edit-style/types";

const FORMAT = "backstage-style";
export const STYLE_FILE_ENDING = "backstage-style.json";
const MAX_NAME = 80;
const FALLBACK_NAME = "Imported style";

export class StyleFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StyleFileError";
  }
}

/** The look alone: whose hand changed it says nothing to someone else. */
const onlyLook = <T>(
  part: StylePart<T> | null | undefined
): StylePart<T> | null =>
  part ? { on: part.on, value: part.value, evidence: [] } : null;

const withoutPicture = (rule: LayoutRule): LayoutRule =>
  rule.frame.background.type === "image"
    ? { ...rule, frame: { ...rule.frame, background: { type: "none" } } }
    : rule;

const toShare = (style: EditStyle): EditStyle => ({
  pace: onlyLook(style.pace),
  captions: onlyLook(style.captions),
  layout: onlyLook(
    style.layout && {
      ...style.layout,
      value: withoutPicture(style.layout.value),
    }
  ),
  titles: onlyLook(style.titles),
  ...(style.zooms ? { zooms: onlyLook(style.zooms) } : {}),
  ...(style.sound ? { sound: onlyLook(style.sound) } : {}),
  ...(style.thumbnail ? { thumbnail: onlyLook(style.thumbnail) } : {}),
  collectionId: null,
});

/** The text of the file. */
export const exportEditStyle = (preset: {
  name: string;
  value: EditStyle;
}): string =>
  `${JSON.stringify(
    {
      format: FORMAT,
      schemaVersion: EDIT_STYLE_SCHEMA_VERSION,
      name: preset.name,
      style: toShare(preset.value),
    },
    null,
    2
  )}\n`;

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** Throws a `StyleFileError` in plain words when the text is not a style. */
export const importEditStyle = (
  text: string
): { name: string; value: EditStyle } => {
  const file = parse(text);
  if (!(isPlainObject(file) && file.format === FORMAT)) {
    throw new StyleFileError("This file is not a Backstage style.");
  }
  if (
    typeof file.schemaVersion === "number" &&
    file.schemaVersion > EDIT_STYLE_SCHEMA_VERSION
  ) {
    throw new StyleFileError(
      "This style was made with a newer version of Backstage. Update the app to use it."
    );
  }
  const style = sanitizeEditStyle(file.style);
  if (!style) {
    throw new StyleFileError("This style file is damaged.");
  }
  const name = readString(file.name, "").trim().slice(0, MAX_NAME);
  // A file from elsewhere never names a picture on this computer.
  return { name: name || FALLBACK_NAME, value: toShare(style) };
};
