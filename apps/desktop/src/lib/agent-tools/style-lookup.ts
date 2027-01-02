// The collections, reference videos and styles an agent names by id, and what
// it is told when there is no such one.

import type { Preset } from "@/lib/presets/preset-collection";
import { useEditStylesStore } from "@/studio/presets/edit-style/edit-style-store";
import type { EditStyle } from "@/studio/presets/edit-style/types";
import { useReferenceCollectionsStore } from "@/studio/references/references-store";
import type {
  ReferenceCollection,
  VideoReference,
} from "@/studio/references/types";
import { str, type ToolArgs } from "./types";

export const NO_COLLECTION =
  "There is no such collection. Call backstage_list_references for the ids.";
const NO_REFERENCE =
  "There is no such video in this collection. Call backstage_list_references for the ids.";
export const NO_STYLE =
  "There is no such style. Call backstage_list_styles for the ids.";

/** Another computer on the network, or a device: never opened for an agent. */
const NETWORK_PATH = /^[\\/]{2}/;

export const isNetworkPath = (path: string): boolean => NETWORK_PATH.test(path);

export const loadCollections = async (): Promise<
  Preset<ReferenceCollection>[]
> => {
  await useReferenceCollectionsStore.getState().load();
  return useReferenceCollectionsStore.getState().presets;
};

export const loadStyles = async (): Promise<Preset<EditStyle>[]> => {
  await useEditStylesStore.getState().load();
  return useEditStylesStore.getState().presets;
};

export const findStyle = async (
  args: ToolArgs
): Promise<Preset<EditStyle> | undefined> => {
  const styles = await loadStyles();
  return styles.find(({ id }) => id === str(args, "styleId"));
};

/** The video, or why there is none. */
export const findReference = async (
  args: ToolArgs
): Promise<VideoReference | string> => {
  const collections = await loadCollections();
  const collection = collections.find(
    ({ id }) => id === str(args, "collectionId")
  );
  if (!collection) {
    return NO_COLLECTION;
  }
  return (
    collection.value.references.find(
      ({ id }) => id === str(args, "referenceId")
    ) ?? NO_REFERENCE
  );
};
