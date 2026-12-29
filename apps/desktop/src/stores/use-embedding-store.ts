import { create } from "zustand";
import { logger } from "@/lib/logger";
import {
  deleteEmbedding,
  deleteEmbeddingsBatch,
  getEmbeddedProjectIds,
  markEmbeddingFailed,
  storeEmbedding,
} from "@/lib/semantic-search";
import { loadPreview } from "@/lib/thumbnail-storage";

const CONCURRENCY = 3;

/** The AI SDK behind the providers, loaded when search needs it, not at start. */
const loadProvider = () => import("@/lib/embedding-provider");

export interface EmbeddingProgress {
  current: number;
  total: number;
  failed: number;
}

/** The indexing run going on now, shared by every caller that asks for one. */
let batchRun: Promise<void> | null = null;
/** Project ids asked for while a run was going: indexed again once it ends. */
let batchAgain: string[] | null = null;
/** Projects with a scheduled embed going, and whether a newer save waits. */
const singleRuns = new Map<string, boolean>();

interface EmbeddingState {
  isEmbedding: boolean;
  progress: EmbeddingProgress;
  embeddedIds: Set<string>;
  /**
   * Goes up when the index changes outside a run, and once when a run ends,
   * so an open search can ask again and show the projects indexed since.
   */
  indexVersion: number;

  loadEmbeddedIds: () => Promise<void>;

  /**
   * Embeds one project soon, after the caller's turn. Saves that land while
   * that project is still being embedded are folded into one more run, so the
   * newest image is the one that stays in the index.
   */
  scheduleEmbed: (projectId: string) => void;

  // Embed a specific image immediately (returns error string if fails)
  embedSingle: (projectId: string) => Promise<string | null>;

  /**
   * Embeds every given project that has no vector yet. A call while a run is
   * going waits for that run and then indexes once more, so projects added or
   * a model changed in the meantime are not skipped.
   */
  checkAndEmbedMissing: (
    allProjectIds: string[],
    onProgress?: (progress: EmbeddingProgress) => void
  ) => Promise<void>;

  // Remove embedding for a project
  removeEmbedding: (projectId: string) => Promise<void>;
  removeEmbeddingsBatch: (projectIds: string[]) => Promise<void>;
}

export const useEmbeddingStore = create<EmbeddingState>()((set, get) => {
  /** Indexes the given projects that have no vector yet, with progress. */
  const embedMissing = async (
    allProjectIds: string[],
    onProgress?: (progress: EmbeddingProgress) => void
  ): Promise<void> => {
    // The active provider must be ready before we try to embed anything: the
    // local model installed, or a key for the chosen cloud provider.
    try {
      const { getEmbeddingProviderStatus } = await loadProvider();
      const status = await getEmbeddingProviderStatus();
      if (!status.ready) {
        logger.warn(
          { provider: status.provider, reason: status.reason },
          "[Embedding] Provider not ready, skipping embedding"
        );
        return;
      }
    } catch (err) {
      logger.error({ err }, "[Embedding] Failed to check provider status");
      return;
    }

    const embeddedSet = new Set(await getEmbeddedProjectIds());
    const missing = allProjectIds.filter((id) => !embeddedSet.has(id));

    if (missing.length === 0) {
      logger.info("[Embedding] All projects already embedded");
      set({ embeddedIds: embeddedSet });
      return;
    }

    logger.info({ count: missing.length }, "[Embedding] Starting batch embed");

    set({
      isEmbedding: true,
      embeddedIds: embeddedSet,
      progress: { current: 0, total: missing.length, failed: 0 },
    });

    let current = 0;
    let failed = 0;

    try {
      // Process in batches of CONCURRENCY
      for (let i = 0; i < missing.length; i += CONCURRENCY) {
        const batch = missing.slice(i, i + CONCURRENCY);

        await Promise.all(
          batch.map(async (projectId) => {
            const err = await get().embedSingle(projectId);
            current += 1;
            if (err) {
              failed += 1;
            }
            const progress = { current, total: missing.length, failed };
            set({ progress });
            onProgress?.(progress);
          })
        );
      }
    } finally {
      // A run that stops early must not leave the index marked busy.
      set((state) => ({
        isEmbedding: false,
        progress: { current, total: missing.length, failed },
        indexVersion: state.indexVersion + 1,
      }));
    }

    logger.info(
      { embedded: current - failed, failed },
      "[Embedding] Batch embed complete"
    );
  };

  /** Runs embedMissing, then again for any call that came in meanwhile. */
  const runBatches = async (
    first: string[],
    onProgress?: (progress: EmbeddingProgress) => void
  ): Promise<void> => {
    try {
      let next: string[] | null = first;
      while (next) {
        batchAgain = null;
        await embedMissing(next, onProgress);
        next = batchAgain;
      }
    } finally {
      batchRun = null;
      batchAgain = null;
    }
  };

  /** Embeds one project now, and again while a newer save is waiting. */
  const runScheduled = (projectId: string) => {
    setTimeout(() => {
      get()
        .embedSingle(projectId)
        .catch((err) => {
          logger.error(
            { err, projectId },
            "[Embedding] Scheduled embed failed"
          );
        })
        .finally(() => {
          if (singleRuns.get(projectId)) {
            singleRuns.set(projectId, false);
            runScheduled(projectId);
          } else {
            singleRuns.delete(projectId);
          }
        });
    }, 0);
  };

  return {
    isEmbedding: false,
    progress: { current: 0, total: 0, failed: 0 },
    embeddedIds: new Set(),
    indexVersion: 0,

    loadEmbeddedIds: async () => {
      try {
        const ids = await getEmbeddedProjectIds();
        set({ embeddedIds: new Set(ids) });
      } catch (err) {
        logger.error({ err }, "[Embedding] Failed to load embedded IDs");
      }
    },

    scheduleEmbed: (projectId) => {
      if (singleRuns.has(projectId)) {
        singleRuns.set(projectId, true);
        return;
      }
      singleRuns.set(projectId, false);
      runScheduled(projectId);
    },

    embedSingle: async (projectId) => {
      try {
        const previewDataUrl = await loadPreview(projectId);
        if (!previewDataUrl) {
          return `No image found for ${projectId}`;
        }

        const { embedImageForIndex } = await loadProvider();
        const { embedding, modelVersion } =
          await embedImageForIndex(previewDataUrl);
        await storeEmbedding(projectId, embedding, modelVersion);

        set((state) => ({
          embeddedIds: new Set([...state.embeddedIds, projectId]),
          // A run counts once at its end instead of once per project.
          indexVersion: state.isEmbedding
            ? state.indexVersion
            : state.indexVersion + 1,
        }));

        logger.info({ projectId }, "[Embedding] Embedded successfully");
        return null;
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        logger.error({ err, projectId }, "[Embedding] Failed to embed");
        await markEmbeddingFailed(projectId, reason).catch((markErr) => {
          // The project is still missing from the index, so it is retried.
          logger.error(
            { err: markErr, projectId },
            "[Embedding] Failed to record the failure"
          );
        });
        return reason;
      }
    },

    checkAndEmbedMissing: (allProjectIds, onProgress) => {
      if (batchRun) {
        batchAgain = allProjectIds;
        return batchRun;
      }
      if (get().isEmbedding) {
        return Promise.resolve();
      }
      batchRun = runBatches(allProjectIds, onProgress);
      return batchRun;
    },

    removeEmbedding: async (projectId) => {
      try {
        await deleteEmbedding(projectId);
        set((state) => {
          const next = new Set(state.embeddedIds);
          next.delete(projectId);
          return { embeddedIds: next };
        });
      } catch (err) {
        logger.error(
          { err, projectId },
          "[Embedding] Failed to remove embedding"
        );
      }
    },

    removeEmbeddingsBatch: async (projectIds) => {
      try {
        await deleteEmbeddingsBatch(projectIds);
        set((state) => {
          const next = new Set(state.embeddedIds);
          for (const id of projectIds) {
            next.delete(id);
          }
          return { embeddedIds: next };
        });
      } catch (err) {
        logger.error({ err }, "[Embedding] Failed to batch remove embeddings");
      }
    },
  };
});
