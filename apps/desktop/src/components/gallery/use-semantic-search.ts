import { useEffect } from "react";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { useEmbeddingStore } from "@/stores/use-embedding-store";
import { useGalleryUIStore } from "@/stores/use-gallery-ui-store";

const DEBOUNCE_MS = 500;

/**
 * Runs the gallery's semantic search 500 ms after typing stops while the
 * search mode is "semantic", and clears the results whenever the query is
 * empty, the mode is "text" or the feature is off in Settings.
 */
export function useSemanticSearch() {
  const query = useGalleryUIStore((s) => s.searchQuery);
  const mode = useGalleryUIStore((s) => s.searchMode);
  const enabled = useAppSettingsStore((s) => s.semanticSearchEnabled);

  useEffect(() => {
    const { setSemanticResultIds, setIsSemanticSearching } =
      useGalleryUIStore.getState();
    const reset = () => {
      setSemanticResultIds(null);
      setIsSemanticSearching(false);
    };
    if (!enabled || mode !== "semantic") {
      reset();
      return;
    }
    if (!query.trim()) {
      reset();
      return;
    }
    setIsSemanticSearching(true);
    const timer = setTimeout(async () => {
      const ids = await useEmbeddingStore
        .getState()
        .performSemanticSearch(query);
      setSemanticResultIds(ids);
      setIsSemanticSearching(false);
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, mode, enabled]);
}
