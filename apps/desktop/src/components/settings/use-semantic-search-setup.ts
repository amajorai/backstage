import { listen } from "@tauri-apps/api/event";
import { toast } from "@yusufceng1z/ding-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  type EmbeddingProviderStatus,
  ensureEmbeddingModelsReady,
  getActiveEmbeddingModelVersion,
  getEmbeddingProviderStatus,
} from "@/lib/embedding-provider";
import { messageOf } from "@/lib/error-message";
import { runningEmbeddingDownload } from "@/lib/local-embedding";
import { logger } from "@/lib/logger";
import { indexMissingProjects } from "@/lib/semantic-index";
import {
  clearEmbeddingsOtherModel,
  deleteEmbeddingsBatch,
  getEmbeddedProjectIds,
  getEmbeddingStats,
  getFailureReasons,
  resetFailedEmbeddings,
} from "@/lib/semantic-search";
import { useAiSettingsStore } from "@/stores/use-ai-settings-store";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { useEmbeddingStore } from "@/stores/use-embedding-store";
import { useGalleryStore } from "@/stores/use-gallery-store";

/** What the index on disk holds, read for Settings > AI. */
interface IndexState {
  indexedIds: Set<string>;
  failed: number;
  /** The most common reason a project could not be indexed. */
  firstFailure: string | null;
}

/** The model download, with its percent once the size is known. */
export interface DownloadState {
  percent: number | null;
}

const NOT_SET_UP_REASON = "Search is not set up yet";

const NOT_SET_UP: EmbeddingProviderStatus = {
  modelVersion: "",
  provider: "local",
  ready: false,
  reason: NOT_SET_UP_REASON,
};

/**
 * True when search runs on the on-device model. A route that is not ready
 * also reads "local" on a build with the engine, so a provider route missing
 * its key is told apart by the route itself.
 */
const isOnDevice = (
  status: EmbeddingProviderStatus | null,
  routeKind: string
): boolean => status?.provider === "local" && routeKind !== "provider";

const downloadFailed = (reason: string) =>
  `Could not download the search model (${reason}). Check your connection and try again.`;

/**
 * The state and actions behind the semantic search part of Settings > AI.
 * Indexing progress comes from the embedding store, so a run started by the
 * gallery or by a Search route change shows here too, and the counts are
 * read again whenever a run ends or the index changes.
 */
export function useSemanticSearchSetup() {
  const enabled = useAppSettingsStore((s) => s.semanticSearchEnabled);
  const setEnabled = useAppSettingsStore((s) => s.setSemanticSearchEnabled);
  const route = useAiSettingsStore((s) => s.settings.routing.embeddings);
  const keyed = useAiSettingsStore((s) => s.keyed);
  const indexing = useEmbeddingStore((s) =>
    s.isEmbedding ? s.progress : null
  );
  const indexVersion = useEmbeddingStore((s) => s.indexVersion);
  const thumbnails = useGalleryStore((s) => s.thumbnails);
  const galleryLoaded = useGalleryStore((s) => s.isLoaded);

  const [status, setStatus] = useState<EmbeddingProviderStatus | null>(null);
  const [download, setDownload] = useState<DownloadState | null>(() =>
    runningEmbeddingDownload() ? { percent: null } : null
  );
  const [index, setIndex] = useState<IndexState | null>(null);
  const [indexError, setIndexError] = useState<string | null>(null);
  const [askClear, setAskClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  const checkStatus = useCallback(async () => {
    const next = await getEmbeddingProviderStatus().catch((err) => {
      logger.error({ err }, "[Embedding] Status check failed");
      return NOT_SET_UP;
    });
    setStatus(next);
    return next;
  }, []);

  // A changed Search route or a key added or removed above can change it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: route and keyed only trigger a fresh check
  useEffect(() => {
    checkStatus();
  }, [checkStatus, route, keyed]);

  const loadIndex = useCallback(async () => {
    try {
      const [ids, stats] = await Promise.all([
        getEmbeddedProjectIds(),
        getEmbeddingStats(),
      ]);
      const reasons = stats.failed > 0 ? await getFailureReasons() : [];
      setIndex({
        indexedIds: new Set(ids),
        failed: stats.failed,
        firstFailure: reasons[0]?.reason ?? null,
      });
      setIndexError(null);
    } catch (error) {
      setIndexError(messageOf(error));
    }
  }, []);

  const busy = indexing !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: busy and indexVersion only trigger a fresh read
  useEffect(() => {
    if (enabled) {
      loadIndex();
    }
  }, [enabled, loadIndex, busy, indexVersion]);

  useEffect(() => {
    const unlisten = listen<{ downloaded: number; total: number }>(
      "embedding-download-progress",
      (event) => {
        const { downloaded, total } = event.payload;
        if (total > 0) {
          const percent = Math.round((downloaded / total) * 100);
          // Only while a download is shown here: a late event must
          // not bring the note back.
          setDownload((going) => (going ? { percent } : going));
        }
      }
    );
    return () => {
      unlisten.then((stop) => stop()).catch(() => undefined);
    };
  }, []);

  // Opened during a download from another screen: show it until it is done.
  useEffect(() => {
    let open = true;
    const done = () => {
      if (open) {
        setDownload(null);
        checkStatus();
      }
    };
    runningEmbeddingDownload()?.then(done, done);
    return () => {
      open = false;
    };
  }, [checkStatus]);

  /** Gallery projects in the index, out of how many there are. */
  const counts = useMemo(() => {
    if (!index) {
      return null;
    }
    if (!galleryLoaded) {
      return { indexed: index.indexedIds.size, total: null };
    }
    const indexed = thumbnails.filter((t) => index.indexedIds.has(t.id));
    return { indexed: indexed.length, total: thumbnails.length };
  }, [index, thumbnails, galleryLoaded]);

  const runIndex = useCallback(async () => {
    try {
      const ran = await indexMissingProjects();
      if (!ran) {
        await checkStatus();
      }
    } catch (error) {
      toast.error("Could not index your projects", {
        description: messageOf(error),
      });
    }
    await loadIndex();
  }, [checkStatus, loadIndex]);

  /**
   * Gets the on-device model when search runs on this device and checks the
   * route again. Null when search is ready, else the reason it is not, which
   * names the download error when getting the model failed.
   */
  const prepare = useCallback(async (): Promise<string | null> => {
    const before = await checkStatus();
    if (before.ready) {
      return null;
    }
    if (isOnDevice(before, route.kind)) {
      setDownload({ percent: null });
      try {
        await ensureEmbeddingModelsReady();
      } catch (err) {
        logger.error({ err }, "[Embedding] Model download failed");
        await checkStatus();
        return downloadFailed(messageOf(err));
      } finally {
        setDownload(null);
      }
    }
    const after = await checkStatus();
    return after.ready ? null : (after.reason ?? NOT_SET_UP_REASON);
  }, [checkStatus, route.kind]);

  const turnOn = useCallback(async () => {
    const notReady = await prepare();
    if (notReady) {
      toast.error("Search is not set up yet", { description: notReady });
      return;
    }
    // Vectors from an earlier model cannot be compared with new ones.
    const modelVersion = await getActiveEmbeddingModelVersion();
    await clearEmbeddingsOtherModel(modelVersion).catch((err) => {
      logger.error({ err }, "[Embedding] Clearing old vectors failed");
    });
    await setEnabled(true);
    // A failed save keeps the switch off: indexing now would fill an index
    // that search does not use.
    if (!useAppSettingsStore.getState().semanticSearchEnabled) {
      toast.error("Could not turn on search", {
        description: "The setting could not be saved. Try again.",
      });
      return;
    }
    setAskClear(false);
    await runIndex();
  }, [prepare, setEnabled, runIndex]);

  const turnOff = useCallback(async () => {
    await setEnabled(false);
    // A failed save leaves search on: asking about the index would be wrong.
    if (useAppSettingsStore.getState().semanticSearchEnabled) {
      toast.error("Could not turn off search", {
        description: "The setting could not be saved. Try again.",
      });
      return;
    }
    setAskClear(true);
  }, [setEnabled]);

  /** The "Set up" button while search is on but cannot run. */
  const setUp = useCallback(async () => {
    const notReady = await prepare();
    if (notReady) {
      toast.error("Search is not set up yet", { description: notReady });
      return;
    }
    await runIndex();
  }, [prepare, runIndex]);

  const retryFailed = useCallback(async () => {
    try {
      await resetFailedEmbeddings();
    } catch (error) {
      toast.error("Could not try again", { description: messageOf(error) });
      return;
    }
    await runIndex();
  }, [runIndex]);

  const clearIndex = useCallback(async () => {
    setClearing(true);
    try {
      await deleteEmbeddingsBatch(await getEmbeddedProjectIds());
      await resetFailedEmbeddings();
      await useEmbeddingStore.getState().loadEmbeddedIds();
      await loadIndex();
      setAskClear(false);
      toast.success("Search index deleted");
    } catch (error) {
      toast.error("Could not delete the search index", {
        description: messageOf(error),
      });
    } finally {
      setClearing(false);
    }
  }, [loadIndex]);

  return {
    enabled,
    status,
    // Only the on-device model can be set up from here.
    canSetUp: isOnDevice(status, route.kind),
    download,
    indexing,
    counts,
    failed: enabled ? (index?.failed ?? 0) : 0,
    firstFailure: index?.firstFailure ?? null,
    indexError: enabled ? indexError : null,
    askClear,
    clearing,
    turnOn,
    turnOff,
    setUp,
    retryFailed,
    keepIndex: () => setAskClear(false),
    clearIndex,
  };
}
