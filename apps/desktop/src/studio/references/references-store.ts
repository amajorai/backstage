// Collections of reference videos, kept in `presets.json` like the other
// saved lists. The background reading and the page change the same list, so
// every change goes through `changeReferences` or `inTurn`: one after the
// other, each starting from the newest list.

import { createPresetStore } from "@/lib/presets/create-preset-store";
import type { Preset } from "@/lib/presets/preset-collection";
import { sanitizeReferenceCollection } from "@/studio/references/sanitize-reference";
import type {
  ReferenceCollection,
  VideoReference,
} from "@/studio/references/types";

/** 1: the first collections. */
export const REFERENCE_COLLECTION_SCHEMA_VERSION = 1;

export const useReferenceCollectionsStore =
  createPresetStore<ReferenceCollection>({
    key: "referenceCollections",
    label: "References",
    schemaVersion: REFERENCE_COLLECTION_SCHEMA_VERSION,
    migrations: {},
    sanitize: sanitizeReferenceCollection,
    seed: () => [],
  });

let last: Promise<unknown> = Promise.resolve();

/** Runs `task` after the changes before it. */
export const inTurn = <T>(task: () => Promise<T>): Promise<T> => {
  const run = last.then(task);
  last = run.catch(() => undefined);
  return run;
};

export const findCollection = (
  collectionId: string
): Preset<ReferenceCollection> | undefined =>
  useReferenceCollectionsStore
    .getState()
    .presets.find((collection) => collection.id === collectionId);

export const findReference = (
  collectionId: string,
  referenceId: string
): VideoReference | undefined =>
  findCollection(collectionId)?.value.references.find(
    (reference) => reference.id === referenceId
  );

/**
 * Changes the references of one collection. `next` gets the newest list.
 * Returns false when the collection is gone.
 */
export const changeReferences = (
  collectionId: string,
  next: (references: readonly VideoReference[]) => VideoReference[]
): Promise<boolean> =>
  inTurn(async () => {
    const store = useReferenceCollectionsStore.getState();
    await store.load();
    const collection = findCollection(collectionId);
    if (!collection) {
      return false;
    }
    await store.replaceValue(collectionId, {
      ...collection.value,
      references: next(collection.value.references),
    });
    return true;
  });

/** Changes one reference. Returns null when it was removed in the meantime. */
export const changeReference = async (
  collectionId: string,
  referenceId: string,
  next: (reference: VideoReference) => VideoReference
): Promise<VideoReference | null> => {
  let changed: VideoReference | null = null;
  const found = await changeReferences(collectionId, (references) =>
    references.map((reference) => {
      if (reference.id !== referenceId) {
        return reference;
      }
      changed = next(reference);
      return changed;
    })
  );
  return found ? changed : null;
};
