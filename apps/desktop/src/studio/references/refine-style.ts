// What the videos of a style's collection say now, to update the style with.

import {
  buildEditStyle,
  NothingMeasuredError,
} from "@/studio/presets/edit-style/build";
import type { RefinedStyle } from "@/studio/presets/edit-style/refine";
import type { EditStyle } from "@/studio/presets/edit-style/types";
import { PART_TITLES } from "@/studio/references/components/style-words";
import { joinWords } from "@/studio/references/findings";
import {
  findCollection,
  useReferenceCollectionsStore,
} from "@/studio/references/references-store";

export interface FreshStyle {
  style: EditStyle;
  /** How many videos of the collection are read. */
  videos: number;
}

/** Throws in plain words when the collection gives no style now. */
export const freshStyleOf = async (
  collectionId: string | null
): Promise<FreshStyle> => {
  await useReferenceCollectionsStore.getState().load();
  const collection = collectionId ? findCollection(collectionId) : undefined;
  if (!collection) {
    throw new Error("The collection this style was made from is gone.");
  }
  const { references } = collection.value;
  const videos = references.filter(({ status }) => status === "ready").length;
  const read = videos > 0 || references.some(({ thumbnail }) => thumbnail);
  try {
    return { style: buildEditStyle(collection.id, references), videos };
  } catch (error) {
    if (read && error instanceof NothingMeasuredError) {
      throw new Error(
        "Nothing in these videos was clear enough to update the style from. Add more videos."
      );
    }
    throw error;
  }
};

const partWords = (parts: RefinedStyle["updated"]): string => {
  const [first, ...others] = parts.map((part) => PART_TITLES[part]);
  return first
    ? joinWords([first, ...others.map((title) => title.toLowerCase())])
    : "";
};

/** What an update did, in two short lines. */
export const refinedWords = (
  { updated, kept }: RefinedStyle,
  videos: number
): { title: string; description: string } => ({
  title:
    updated.length > 0
      ? `Updated: ${partWords(updated)}`
      : "The style already matches its videos",
  description: [
    videos > 0
      ? `${videos} ${videos === 1 ? "video" : "videos"} read.`
      : "Only thumbnails were read.",
    ...(kept.length > 0 ? [`Kept as you set it: ${partWords(kept)}.`] : []),
  ].join(" "),
});
