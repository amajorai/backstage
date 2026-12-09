// What the update UI reads: the machine's state (`update-machine.ts`), the
// pending update, a manual download offer and the unsaved-work question.
// The runner (`update-runner.ts`) is the only writer of `phase`.

import type { Update } from "@tauri-apps/plugin-updater";
import { create } from "zustand";
import type { ManualUpdate } from "@/hooks/update-offer";
import { IDLE, type UpdateState } from "@/lib/updates/update-machine";

/** How this copy was installed (`update_install_info` in Rust). */
export interface InstallInfo {
  kind: string;
  /** An install needs no prompt of any kind, so it may run on quit. */
  silent: boolean;
}

interface UpdateStore {
  phase: UpdateState;
  /** The update found by the last check, kept until it is installed. */
  available: Update | null;
  manualUpdate: ManualUpdate | null;
  installInfo: InstallInfo | null;
  /** The version the unsaved-work dialog is about, or null when closed. */
  unsavedPrompt: string | null;
  setManualUpdate: (v: ManualUpdate | null) => void;
}

export const useUpdateStore = create<UpdateStore>()((set) => ({
  phase: IDLE,
  available: null,
  manualUpdate: null,
  installInfo: null,
  unsavedPrompt: null,
  setManualUpdate: (v) => set({ manualUpdate: v }),
}));

/** A check is running (only one at a time). */
export const isChecking = (phase: UpdateState): boolean =>
  phase.status === "checking";

/** The update is downloading in the background. */
export const isDownloading = (phase: UpdateState): boolean =>
  phase.status === "downloading";

/** The download is done and verified: the app can restart to update. */
export const readyVersion = (phase: UpdateState): string | null =>
  phase.status === "ready" || phase.status === "deferred"
    ? phase.version
    : null;

/** Download progress in percent, 0 when nothing downloads. */
export const downloadProgress = (phase: UpdateState): number =>
  phase.status === "downloading" ? phase.progress : 0;
