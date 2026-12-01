// State of the local models for the whole app (Settings > Local AI and the
// editor sections): not downloaded, downloading with progress, ready, or
// failed with a readable reason. Download and Delete go through here.

import { create } from "zustand";
import { downloadUhm, unloadUhm } from "@/studio/ai/engines/desert-ant-client";
import type { ParakeetBackend } from "@/studio/ai/engines/parakeet";
import {
  downloadParakeet,
  unloadParakeet,
} from "@/studio/ai/engines/parakeet-client";
import { LicenseCheckError, type ProgressFn } from "@/studio/ai/engines/types";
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
  download: (onProgress: ProgressFn) => Promise<unknown>;
  /** Frees the loaded model (it holds its files open and its memory). */
  unload: () => void;
  isCached: () => Promise<boolean>;
  removeFiles: () => Promise<void>;
}

// The storage helpers are imported on demand: they live with the code that
// loads each model.
const MODEL_OPS: Record<DownloadableModelId, ModelOps> = {
  parakeet: {
    download: (onProgress) => downloadParakeet(onProgress),
    unload: unloadParakeet,
    isCached: async () =>
      (await import("@/studio/ai/engines/parakeet")).isParakeetCached(),
    removeFiles: async () =>
      (await import("@/studio/ai/engines/parakeet")).deleteParakeetCache(),
  },
  uhm: {
    download: (onProgress) => downloadUhm(onProgress),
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
  remove: (model: DownloadableModelId) => Promise<void>;
  /** A job in the editor loaded or failed to load a model. */
  report: (model: DownloadableModelId, status: ModelStatus) => void;
}

const NETWORK_FAILURE = /fetch|network|HTTP/i;

export const modelStatusFromError = (error: unknown): ModelStatus => {
  if (error instanceof LicenseCheckError) {
    return { state: "failed", reason: error.message, license: true };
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
      try {
        await MODEL_OPS[model].download((fraction) =>
          setStatus(model, { state: "downloading", progress: fraction })
        );
        setStatus(model, { state: "ready" });
      } catch (error) {
        setStatus(model, modelStatusFromError(error));
      }
    },
    remove: async (model) => {
      MODEL_OPS[model].unload();
      await MODEL_OPS[model].removeFiles();
      setStatus(model, { state: "not-downloaded" });
    },
    report: (model, status) => setStatus(model, status),
  };
});
