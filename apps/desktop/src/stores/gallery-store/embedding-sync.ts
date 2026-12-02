import { useAppSettingsStore } from "@/stores/use-app-settings-store";

// The embedding store is imported lazily so its code stays out of the
// startup bundle when semantic search is off.
const embeddingStore = () =>
  import("@/stores/use-embedding-store").then(({ useEmbeddingStore }) =>
    useEmbeddingStore.getState()
  );

/** Queues an embedding for a saved project when semantic search is on. */
export function scheduleEmbedIfEnabled(id: string) {
  if (!useAppSettingsStore.getState().semanticSearchEnabled) return;
  embeddingStore().then((store) => store.scheduleEmbed(id));
}

/** Drops the embeddings of projects that left the gallery. */
export function scheduleRemoveEmbeddings(ids: string[]) {
  if (ids.length === 0) return;
  embeddingStore().then((store) =>
    store.removeEmbeddingsBatch(ids).catch(() => {})
  );
}
