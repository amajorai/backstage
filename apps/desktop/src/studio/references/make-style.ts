// Makes a style from a collection of reference videos.

import type { Preset } from "@/lib/presets/preset-collection";
import {
  buildEditStyle,
  NothingMeasuredError,
} from "@/studio/presets/edit-style/build";
import type { EditStyle } from "@/studio/presets/edit-style/types";
import {
  findCollection,
  useReferenceCollectionsStore,
} from "@/studio/references/references-store";
import { addStyle } from "@/studio/references/style-actions";
import type { ReferenceCollection } from "@/studio/references/types";

/** The style, or why there is none: read, but with nothing clear in it. */
const styleFrom = ({ id, value }: Preset<ReferenceCollection>): EditStyle => {
  try {
    return buildEditStyle(id, value.references);
  } catch (error) {
    const read = value.references.some(
      ({ status, thumbnail }) => status === "ready" || thumbnail
    );
    if (read && error instanceof NothingMeasuredError) {
      throw new Error(
        "Nothing in these videos was clear enough to make a style from. Add more videos."
      );
    }
    throw error;
  }
};

/** Makes a style from the videos and thumbnails that were read. */
export const makeStyle = async (
  collectionId: string,
  name?: string
): Promise<Preset<EditStyle>> => {
  await useReferenceCollectionsStore.getState().load();
  const collection = findCollection(collectionId);
  if (!collection) {
    throw new Error("This collection was deleted.");
  }
  return await addStyle(name?.trim() || collection.name, styleFrom(collection));
};
