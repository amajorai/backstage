// The BRIA background removal models for the onboarding and the settings:
// whether this build has them, their files, downloads and download progress.
// Every BRIA status and download command is called here and only on builds
// that have them (`is_bria_available`), so release builds never call a
// command that is not registered.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useState } from "react";
import { reconcileBriaProvider } from "@/lib/bria-availability";
import {
  BRIA_MODEL_COMMANDS,
  type BriaDownloadProgress,
  type BriaModel,
  type BriaModelStatus,
  briaDownloadPercent,
} from "@/lib/bria-models";
import { messageOf } from "@/lib/error-message";
import { getHfToken } from "@/lib/hf-store";

export interface BriaModelState {
  /** Null until the status was read, and on builds without BRIA. */
  status: BriaModelStatus | null;
  downloading: boolean;
  progress: BriaDownloadProgress | null;
  percent: number | null;
  /** Why the last download or status read failed; cleared by a new download. */
  error: string | null;
  /** Downloads the model. Resolves null on success, else why it failed. */
  download: () => Promise<string | null>;
}

const useBriaModel = (model: BriaModel, available: boolean): BriaModelState => {
  const commands = BRIA_MODEL_COMMANDS[model];
  const [status, setStatus] = useState<BriaModelStatus | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<BriaDownloadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      setStatus(await invoke<BriaModelStatus>(commands.status));
    } catch (cause) {
      setError(`The model could not be checked. ${messageOf(cause)}`);
    }
  }, [commands]);

  useEffect(() => {
    if (available) {
      loadStatus();
    }
  }, [available, loadStatus]);

  useEffect(() => {
    if (!available) {
      return;
    }
    const unlisten = listen<BriaDownloadProgress>(commands.progress, (event) =>
      setProgress(event.payload)
    );
    return () => {
      unlisten.then((stop) => stop()).catch(() => undefined);
    };
  }, [available, commands]);

  const download = useCallback(async (): Promise<string | null> => {
    setDownloading(true);
    setProgress(null);
    setError(null);
    try {
      // RMBG-2.0 is gated on Hugging Face: Rust sends the saved token.
      const args =
        model === "v2" ? { hfToken: (await getHfToken()) ?? undefined } : {};
      await invoke(commands.download, args);
      await loadStatus();
      return null;
    } catch (cause) {
      const message = messageOf(cause);
      setError(message);
      return message;
    } finally {
      setDownloading(false);
      setProgress(null);
    }
  }, [commands, loadStatus, model]);

  return {
    status,
    downloading,
    progress,
    percent: briaDownloadPercent(progress),
    error,
    download,
  };
};

/** Both BRIA models. A saved BRIA choice falls back to imgly without BRIA. */
export const useBriaModels = (): {
  available: boolean;
  v1: BriaModelState;
  v2: BriaModelState;
} => {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let live = true;
    reconcileBriaProvider().then((result) => {
      if (live) {
        setAvailable(result);
      }
    });
    return () => {
      live = false;
    };
  }, []);
  return {
    available,
    v1: useBriaModel("v1", available),
    v2: useBriaModel("v2", available),
  };
};
