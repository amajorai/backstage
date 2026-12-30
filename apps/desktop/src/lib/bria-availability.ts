// Whether this build has BRIA background removal. Only builds made with the
// `bria` Cargo feature register its commands (`src-tauri/src/lib.rs`), and
// release builds leave it out. A saved BRIA choice (from a dev build or a
// restored backup) would call a command that does not exist there, so on
// those builds the choice falls back to imgly.

import { invoke } from "@tauri-apps/api/core";
import { usableBgRemovalProvider } from "@/lib/bria-models";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

let availability: Promise<boolean> | null = null;

/** Whether this build has the BRIA commands. Asked once per run. */
export const isBriaAvailable = (): Promise<boolean> => {
  availability ??= invoke<boolean>("is_bria_available").catch(() => false);
  return availability;
};

/** For tests: forget the answer of this build. */
export const resetBriaAvailabilityForTests = (): void => {
  availability = null;
};

/**
 * Saves imgly in place of a BRIA choice this build cannot run, so the
 * settings show the engine that is used. Resolves whether BRIA is available.
 */
export const reconcileBriaProvider = async (): Promise<boolean> => {
  const available = await isBriaAvailable();
  const { bgRemovalProvider, setBgRemovalProvider } =
    useAppSettingsStore.getState();
  const usable = usableBgRemovalProvider(bgRemovalProvider, available);
  if (usable !== bgRemovalProvider) {
    await setBgRemovalProvider(usable);
  }
  return available;
};
