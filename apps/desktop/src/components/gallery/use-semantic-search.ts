import { useEffect, useRef } from "react";
import { messageOf } from "@/lib/error-message";
import { logger } from "@/lib/logger";
import {
  catchUpIndexOnce,
  searchFailedOffline,
  searchProjectsByMeaning,
} from "@/lib/semantic-index";
import { isSemanticSearchOn } from "@/lib/semantic-search-on";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { useEmbeddingStore } from "@/stores/use-embedding-store";
import { useGalleryStore } from "@/stores/use-gallery-store";
import { useGalleryUIStore } from "@/stores/use-gallery-ui-store";

const DEBOUNCE_MS = 500;

const catchUp = () => {
  catchUpIndexOnce().catch((err) => {
    logger.error({ err }, "[Embedding] Session catch-up indexing failed");
  });
};

/**
 * Runs the gallery's semantic search 500 ms after typing stops while the
 * search mode is "semantic", and clears the results whenever the query is
 * empty, the mode is "text", or the feature is off in Settings or left out
 * of this build.
 *
 * A new query drops the old results at once, so the gallery shows the
 * pending skeleton instead of matches for words no longer typed. When the
 * index changes (an indexing run ends, a project is saved) or "Try again"
 * is pressed, the same query asks again and keeps its results on screen
 * until the new answer lands. Only the answer to the latest search is kept.
 * A search that cannot run leaves its reason in the store, and whether it
 * failed for want of a network, so the gallery shows why instead of
 * "No results". With search on, the projects still missing from the index
 * are indexed once per session, tried again after search is set up.
 */
export function useSemanticSearch() {
  const query = useGalleryUIStore((s) => s.searchQuery);
  const mode = useGalleryUIStore((s) => s.searchMode);
  const enabled = useAppSettingsStore(isSemanticSearchOn);
  const galleryLoaded = useGalleryStore((s) => s.isLoaded);
  const indexVersion = useEmbeddingStore((s) => s.indexVersion);
  const retries = useGalleryUIStore((s) => s.semanticRetries);
  /** The query the results on screen answer, or null when there are none. */
  const answered = useRef<string | null>(null);

  useEffect(() => {
    if (enabled && galleryLoaded) {
      catchUp();
    }
  }, [enabled, galleryLoaded]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: indexVersion and retries only trigger a fresh search of the same query
  useEffect(() => {
    const ui = useGalleryUIStore.getState();
    const reset = () => {
      answered.current = null;
      ui.setSemanticResultIds(null);
      ui.setIsSemanticSearching(false);
      ui.setSemanticError(null);
    };
    if (!enabled) {
      // With search switched off in Settings the toggle is gone, so the
      // gallery goes back to name search instead of staying in this mode.
      if (mode === "semantic") {
        ui.setSearchMode("text");
      }
      reset();
      return;
    }
    const text = query.trim();
    if (mode !== "semantic" || !text) {
      reset();
      return;
    }
    if (answered.current !== text) {
      answered.current = null;
      ui.setSemanticResultIds(null);
      ui.setSemanticError(null);
    }
    let cancelled = false;
    ui.setIsSemanticSearching(true);
    const timer = setTimeout(async () => {
      try {
        const ids = await searchProjectsByMeaning(text);
        if (!cancelled) {
          answered.current = text;
          ui.setSemanticResultIds(ids);
          ui.setSemanticError(null);
          // Search works now: index what is still missing, if not done yet.
          catchUp();
        }
      } catch (err) {
        logger.error({ err }, "[Embedding] Semantic search failed");
        const offline = await searchFailedOffline();
        if (!cancelled) {
          answered.current = text;
          ui.setSemanticResultIds([]);
          ui.setSemanticError({ message: messageOf(err), offline });
        }
      } finally {
        if (!cancelled) {
          ui.setIsSemanticSearching(false);
        }
      }
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, mode, enabled, indexVersion, retries]);
}
