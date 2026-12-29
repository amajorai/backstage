// Filling and asking the semantic search index. Settings > AI starts
// indexing from two places (the search switch and the Search route), the
// gallery catches up once per session, and all of them go through here so
// they index the same way.

import type { EmbeddingProviderStatus } from "@/lib/embedding-provider";
import { searchSimilarEmbeddings } from "@/lib/semantic-search";
import type { EmbeddingProgress } from "@/stores/use-embedding-store";

/** How many ranked hits one gallery search keeps. */
const SEARCH_LIMIT = 100;

export type IndexProgress = EmbeddingProgress;

/** The AI SDK behind the providers, loaded when search needs it, not at start. */
const loadProvider = () => import("@/lib/embedding-provider");

/**
 * Why search cannot index right now (no key for the chosen provider, the
 * on-device model not downloaded yet), or null when it can.
 */
export async function searchNotReadyReason(): Promise<string | null> {
  const { getEmbeddingProviderStatus } = await loadProvider();
  const status = await getEmbeddingProviderStatus();
  if (status.ready) {
    return null;
  }
  return status.reason ?? "Search is not set up yet";
}

/**
 * Indexes every gallery project that has no vector for the active model yet.
 * Projects that fail are counted in the index stats with their reason.
 * Resolves false when search is not set up, so nothing could be indexed.
 * Progress is also kept in the embedding store, for screens that did not
 * start the run.
 */
export async function indexMissingProjects(
  onProgress?: (progress: IndexProgress) => void
): Promise<boolean> {
  if (await searchNotReadyReason()) {
    return false;
  }
  const [{ useEmbeddingStore }, { useGalleryStore }] = await Promise.all([
    import("@/stores/use-embedding-store"),
    import("@/stores/use-gallery-store"),
  ]);
  const ids = useGalleryStore.getState().thumbnails.map((item) => item.id);
  await useEmbeddingStore.getState().checkAndEmbedMissing(ids, onProgress);
  return true;
}

let caughtUp: Promise<void> | null = null;

/**
 * Indexes the projects that are still missing a vector, once per app
 * session: projects added while search was off, search switched on during
 * onboarding, or images that failed last time. A later call returns the
 * first run. A run that throws, or that found search not set up yet, is
 * tried again on the next call.
 */
export function catchUpIndexOnce(): Promise<void> {
  if (!caughtUp) {
    caughtUp = indexMissingProjects().then(
      (ran) => {
        if (!ran) {
          caughtUp = null;
        }
      },
      (error: unknown) => {
        caughtUp = null;
        throw error;
      }
    );
  }
  return caughtUp;
}

/** Forgets the session catch-up, for tests. */
export function resetCatchUpForTests(): void {
  caughtUp = null;
}

/**
 * The gallery project ids that match a description, best match first.
 * Throws with a reason the gallery can show when search is not set up or
 * the provider fails, so a broken search never looks like "no matches".
 */
export async function searchProjectsByMeaning(
  query: string
): Promise<string[]> {
  const notReady = await searchNotReadyReason();
  if (notReady) {
    throw new Error(notReady);
  }
  const { embedQueryText } = await loadProvider();
  const embedding = await embedQueryText(query.trim());
  return await searchSimilarEmbeddings(embedding, SEARCH_LIMIT);
}

/**
 * Whether a failed search is down to this device being offline: search is
 * set up and runs on an AI provider, which needs the network. Search on this
 * device works offline, and search that is not set up failed for its reason.
 */
export const failedOffline = (
  online: boolean,
  status: Pick<EmbeddingProviderStatus, "provider" | "ready"> | null
): boolean =>
  !online && status !== null && status.ready && status.provider !== "local";

/** Whether the search that just failed did so because this device is offline. */
export async function searchFailedOffline(): Promise<boolean> {
  if (navigator.onLine) {
    return false;
  }
  const status = await loadProvider()
    .then(({ getEmbeddingProviderStatus }) => getEmbeddingProviderStatus())
    .catch(() => null);
  return failedOffline(false, status);
}
