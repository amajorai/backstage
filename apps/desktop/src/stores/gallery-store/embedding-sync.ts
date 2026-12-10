import { logger } from "@/lib/logger";
import { isSemanticSearchOn } from "@/lib/semantic-search-on";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

// The embedding store is imported lazily so its code stays out of the
// startup bundle when semantic search is off.
const embeddingStore = () =>
  import("@/stores/use-embedding-store").then(({ useEmbeddingStore }) =>
    useEmbeddingStore.getState()
  );

/** Queues an embedding for a saved project when semantic search is on. */
export function scheduleEmbedIfEnabled(id: string) {
  if (!isSemanticSearchOn(useAppSettingsStore.getState())) {
    return;
  }
  embeddingStore().then((store) => store.scheduleEmbed(id));
}

/**
 * Drops the embeddings of projects that left the gallery. A failure leaves
 * rows for projects that no longer exist, which search never shows, so it is
 * logged rather than shown.
 */
export function scheduleRemoveEmbeddings(ids: string[]) {
  if (ids.length === 0) {
    return;
  }
  embeddingStore().then((store) =>
    store.removeEmbeddingsBatch(ids).catch((error: unknown) => {
      logger.warn(
        "[Embeddings] Could not drop embeddings of removed projects",
        {
          count: ids.length,
          error: error instanceof Error ? error.message : String(error),
        }
      );
    })
  );
}
