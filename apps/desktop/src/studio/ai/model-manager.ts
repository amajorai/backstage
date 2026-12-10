// State of the local models for the whole app (Settings > Local AI and the
// editor sections): not downloaded, downloading with progress, ready, or
// failed with a readable reason. Download, Cancel and Delete go through here.

import { create } from "zustand";
import { HfError } from "@/lib/hf-download";
import { downloadUhm, unloadUhm } from "@/studio/ai/engines/desert-ant-client";
import type { ParakeetBackend } from "@/studio/ai/engines/parakeet";
import {
  downloadParakeet,
  unloadParakeet,
} from "@/studio/ai/engines/parakeet-client";
import {
  CancelledError,
  LicenseCheckError,
  type ProgressFn,
} from "@/studio/ai/engines/types";
import type {
  DownloadableModelId,
  LocalModelId,
} from "@/studio/ai/model-catalog";

export type ModelStatus =
  | { state: "unknown" }
  | { state: "not-downloaded" }
  | { state: "downloading"; progress: number | null }
  | { state: "ready" }
  | { state: "failed"; reason: string; license: boolean };

interface ModelOps {
  download: (onProgress: ProgressFn, signal: AbortSignal) => Promise<unknown>;
  /** Frees the loaded model (it holds its files open and its memory). */
  unload: () => void;
  isCached: () => Promise<boolean>;
  removeFiles: () => Promise<void>;
}

// The storage helpers are imported on demand: they live with the code that
// loads each model.
const MODEL_OPS: Record<DownloadableModelId, ModelOps> = {
  parakeet: {
    download: (onProgress, signal) => downloadParakeet(onProgress, signal),
    unload: unloadParakeet,
    isCached: async () =>
      (await import("@/studio/ai/engines/parakeet-files")).isParakeetCached(),
    removeFiles: async () =>
      (
        await import("@/studio/ai/engines/parakeet-files")
      ).deleteParakeetCache(),
  },
  uhm: {
    download: (onProgress, signal) => downloadUhm(onProgress, signal),
    unload: unloadUhm,
    isCached: async () =>
      (await import("@/studio/ai/engines/desert-ant")).isUhmCached(),
    removeFiles: async () =>
      (await import("@/studio/ai/engines/desert-ant")).deleteUhmCache(),
  },
};

interface ModelManagerState {
  status: Record<LocalModelId, ModelStatus>;
  /** Where Parakeet runs on this PC (decides its download), once known. */
  parakeetBackend: ParakeetBackend | null;
  /** Reads which models are already on this PC. */
  refresh: () => Promise<void>;
  download: (model: DownloadableModelId) => Promise<void>;
  /** Stops a download; the model reads as not downloaded. */
  cancel: (model: DownloadableModelId) => void;
  remove: (model: DownloadableModelId) => Promise<void>;
  /** A job in the editor loaded or failed to load a model. */
  report: (model: DownloadableModelId, status: ModelStatus) => void;
}

const NETWORK_FAILURE = /fetch|network|HTTP/i;

export const modelStatusFromError = (error: unknown): ModelStatus => {
  if (error instanceof LicenseCheckError) {
    return { state: "failed", reason: error.message, license: true };
  }
  if (error instanceof CancelledError) {
    return { state: "not-downloaded" };
  }
  if (error instanceof HfError) {
    return { state: "failed", reason: error.message, license: false };
  }
  const message = error instanceof Error ? error.message : String(error);
  return {
    state: "failed",
    reason: NETWORK_FAILURE.test(message)
      ? "The download failed. Check the internet connection and try again."
      : message,
    license: false,
  };
};

export const useModelManager = create<ModelManagerState>()((set, get) => {
  const setStatus = (model: LocalModelId, status: ModelStatus): void =>
    set({ status: { ...get().status, [model]: status } });
  const downloads = new Map<DownloadableModelId, AbortController>();

  return {
    status: {
      "silero-vad": { state: "ready" },
      parakeet: { state: "unknown" },
      uhm: { state: "unknown" },
    },
    parakeetBackend: null,
    refresh: async () => {
      if (!get().parakeetBackend) {
        const { pickParakeetBackend } = await import(
          "@/studio/ai/engines/parakeet"
        );
        set({ parakeetBackend: await pickParakeetBackend() });
      }
      for (const model of ["parakeet", "uhm"] as const) {
        const current = get().status[model].state;
        if (current === "downloading" || current === "ready") {
          continue;
        }
        const cached = await MODEL_OPS[model].isCached().catch(() => false);
        setStatus(model, { state: cached ? "ready" : "not-downloaded" });
      }
    },
    download: async (model) => {
      if (get().status[model].state === "downloading") {
        return;
      }
      setStatus(model, { state: "downloading", progress: null });
      const controller = new AbortController();
      downloads.set(model, controller);
      // A cancelled download has already set its state (`cancel`); whatever
      // it ends with later changes nothing.
      const current = () => downloads.get(model) === controller;
      try {
        await MODEL_OPS[model].download((fraction) => {
          if (current()) {
            setStatus(model, { state: "downloading", progress: fraction });
          }
        }, controller.signal);
        if (current()) {
          setStatus(model, { state: "ready" });
        }
      } catch (error) {
        if (current()) {
          setStatus(model, modelStatusFromError(error));
        }
      } finally {
        if (current()) {
          downloads.delete(model);
        }
      }
    },
    cancel: (model) => {
      const controller = downloads.get(model);
      if (!controller) {
        return;
      }
      downloads.delete(model);
      controller.abort();
      // A load that was past its download is dropped with its memory.
      MODEL_OPS[model].unload();
      setStatus(model, { state: "not-downloaded" });
    },
    remove: async (model) => {
      MODEL_OPS[model].unload();
      await MODEL_OPS[model].removeFiles();
      setStatus(model, { state: "not-downloaded" });
    },
    report: (model, status) => setStatus(model, status),
  };
});
