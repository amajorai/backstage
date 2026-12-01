// The BRIA background removal models as `src-tauri/src/background_removal.rs`
// declares them. Its commands are registered only in builds made with the
// `bria` Cargo feature (release builds leave it out), so they are called only
// after `is_bria_available` (`lib/bria-availability.ts`).

import type { BgRemovalProvider } from "@/stores/use-app-settings-store";

/** `BriaModelStatus` of `background_removal.rs` (snake_case, no rename). */
export interface BriaModelStatus {
  exists: boolean;
  path: string;
  size_bytes: number;
}

export type BriaModel = "v1" | "v2";

/** The commands and the progress event of each model. */
export const BRIA_MODEL_COMMANDS = {
  v1: {
    status: "bria_model_status",
    download: "download_bria_model",
    progress: "bria-download-progress",
  },
  v2: {
    status: "bria_v2_model_status",
    download: "download_bria_v2_model",
    progress: "bria-v2-download-progress",
  },
} as const satisfies Record<BriaModel, Record<string, string>>;

/** Payload of the progress events (`DownloadProgress`, bytes). */
export interface BriaDownloadProgress {
  downloaded: number;
  total: number;
}

/** Whole percent of a download, or null while its size is not known. */
export const briaDownloadPercent = (
  progress: BriaDownloadProgress | null
): number | null =>
  progress && progress.total > 0
    ? Math.round((progress.downloaded / progress.total) * 100)
    : null;

/** The engine that can run: a BRIA choice on a build without BRIA is imgly. */
export const usableBgRemovalProvider = (
  provider: BgRemovalProvider,
  briaAvailable: boolean
): BgRemovalProvider =>
  briaAvailable || provider === "imgly" ? provider : "imgly";
