// State of the local models for the whole app (Settings > Local AI and the
// editor sections): not downloaded, downloading with progress, ready, or
// failed with a readable reason. Download and Delete go through here.

import { create } from "zustand";
import {
  downloadDesertAntModel,
  unloadDesertAntModels,
} from "@/studio/ai/engines/desert-ant-client";
import { LicenseCheckError } from "@/studio/ai/engines/types";
import type { LocalModelId } from "@/studio/ai/model-catalog";

export type ModelStatus =
  | { state: "unknown" }
  | { state: "not-downloaded" }
  | { state: "downloading"; progress: number | null }
  | { state: "ready" }
  | { state: "failed"; reason: string; license: boolean };

export interface ModelStorage {
  isCached: (model: "voz" | "uhm") => Promise<boolean>;
  remove: (model: "voz" | "uhm") => Promise<void>;
}

interface ModelManagerState {
  status: Record<LocalModelId, ModelStatus>;
  /** Reads which models are already on this PC. */
  refresh: () => Promise<void>;
  download: (model: "voz" | "uhm") => Promise<void>;
  remove: (model: "voz" | "uhm") => Promise<void>;
  /** A job in the editor loaded or failed to load a model. */
  report: (model: "voz" | "uhm", status: ModelStatus) => void;
}

const NETWORK_FAILURE = /fetch|network|HTTP/i;

const readable = (error: unknown): ModelStatus => {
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

/** The storage helpers live with the SDK code; imported on demand. */
const storage = async (): Promise<ModelStorage> => {
  const { isModelCached, deleteCachedModel } = await import(
    "@/studio/ai/engines/desert-ant"
  );
  return { isCached: isModelCached, remove: deleteCachedModel };
};

export const useModelManager = create<ModelManagerState>()((set, get) => {
  const setStatus = (model: LocalModelId, status: ModelStatus): void =>
    set({ status: { ...get().status, [model]: status } });

  return {
    status: {
      "silero-vad": { state: "ready" },
      voz: { state: "unknown" },
      uhm: { state: "unknown" },
    },
    refresh: async () => {
      const { isCached } = await storage();
      for (const model of ["voz", "uhm"] as const) {
        const current = get().status[model].state;
        if (current === "downloading" || current === "ready") {
          continue;
        }
        const cached = await isCached(model).catch(() => false);
        setStatus(model, { state: cached ? "ready" : "not-downloaded" });
      }
    },
    download: async (model) => {
      if (get().status[model].state === "downloading") {
        return;
      }
      setStatus(model, { state: "downloading", progress: null });
      try {
        await downloadDesertAntModel(model, (fraction) =>
          setStatus(model, { state: "downloading", progress: fraction })
        );
        setStatus(model, { state: "ready" });
      } catch (error) {
        setStatus(model, readable(error));
      }
    },
    remove: async (model) => {
      // Loaded copies hold the files open and about 1.2 GB of memory.
      unloadDesertAntModels();
      const { remove } = await storage();
      await remove(model);
      setStatus(model, { state: "not-downloaded" });
    },
    report: (model, status) => setStatus(model, status),
  };
});

export const modelStatusFromError = readable;
