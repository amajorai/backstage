// A style after its collection got new videos: the parts follow the videos
// again, the ones the user set themselves stay unless they say otherwise.
// Pure.

import {
  type EditStyle,
  STYLE_PART_KEYS,
  type StylePartKey,
} from "@/studio/presets/edit-style/types";

export interface RefinedStyle {
  style: EditStyle;
  /** Parts with another value than before, also new ones. */
  updated: StylePartKey[];
  /** Parts the user set, left as they are. */
  kept: StylePartKey[];
}

/** The parts the user set by hand. */
export const changedParts = (style: EditStyle): StylePartKey[] =>
  STYLE_PART_KEYS.filter((part) => style[part]?.changed);

const isSame = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** `fresh` is the style the videos give now. */
export const refineStyle = (
  now: EditStyle,
  fresh: EditStyle,
  { replaceChanged }: { replaceChanged: boolean }
): RefinedStyle => {
  const keep = replaceChanged ? [] : changedParts(now);
  const updated: StylePartKey[] = [];
  let style = now;
  for (const part of STYLE_PART_KEYS) {
    const current = now[part];
    const next = fresh[part];
    // A part the videos say nothing about is no reason to lose it.
    if (!next || keep.includes(part)) {
      continue;
    }
    if (!isSame(current?.value, next.value)) {
      updated.push(part);
    }
    style = { ...style, [part]: { ...next, on: current?.on ?? true } };
  }
  return { style, updated, kept: keep };
};
