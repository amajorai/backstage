// What an agent can do with a style besides giving numbers: update it from
// its reference videos, and take parts over from another style.

import type { Preset } from "@/lib/presets/preset-collection";
import { takePart } from "@/studio/presets/edit-style/mix";
import { refineStyle } from "@/studio/presets/edit-style/refine";
import {
  type EditStyle,
  STYLE_PART_KEYS,
} from "@/studio/presets/edit-style/types";
import { freshStyleOf } from "@/studio/references/refine-style";
import { EMPTY_STYLE, partsFromArgs } from "./style-tool-args";
import { str, type ToolArgs } from "./types";

/** `updateFromVideos`: "keep" leaves the parts the user set, "replace" not. */
const updated = async (
  args: ToolArgs,
  now: EditStyle | undefined
): Promise<EditStyle | undefined> => {
  const how = str(args, "updateFromVideos");
  if (how === undefined) {
    return now;
  }
  if (!now) {
    throw new Error(
      "updateFromVideos needs a styleId. Use backstage_make_style for a new style."
    );
  }
  const fresh = await freshStyleOf(now.collectionId);
  return refineStyle(now, fresh.style, { replaceChanged: how === "replace" })
    .style;
};

/**
 * The style to change further; undefined when there is none yet. Throws in
 * plain words when a part cannot be taken or the videos give nothing.
 */
export const startingStyle = async (
  args: ToolArgs,
  now: EditStyle | undefined,
  styles: readonly Preset<EditStyle>[]
): Promise<EditStyle | undefined> => {
  let style = await updated(args, now);
  const sourceId = str(args, "takeFrom");
  if (sourceId === undefined) {
    return style;
  }
  const source = styles.find(({ id }) => id === sourceId);
  if (!source) {
    throw new Error(
      "There is no style with the id in takeFrom. Call backstage_list_styles for the ids."
    );
  }
  const has = STYLE_PART_KEYS.filter((part) => source.value[part]);
  const parts = partsFromArgs(args, "takeParts") ?? has;
  const missing = parts.filter((part) => !has.includes(part));
  if (missing.length > 0) {
    throw new Error(`"${source.name}" has no ${missing.join(", ")}.`);
  }
  for (const part of parts) {
    style = takePart(style ?? EMPTY_STYLE, part, source.value);
  }
  return style;
};
