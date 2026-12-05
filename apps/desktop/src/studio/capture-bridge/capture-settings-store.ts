// The capture settings as Rust reports them (shortcuts, their availability,
// screenshot options), loaded once at startup and after every save. The
// Settings page edits them; menus read the shortcut labels.

import { create } from "zustand";
import { messageOf } from "@/lib/error-message";
import { captureShortcutLabel } from "@/studio/capture-bridge/hud-snapshot";
import {
  type CaptureSettings,
  type CaptureSettingsReport,
  type CaptureShortcutKey,
  captureSettingsGet,
  captureSettingsSet,
} from "@/studio/lib/capture-native";
import { isMacPlatform } from "@/studio/recorder/recorder-hotkeys";

interface CaptureSettingsState {
  report: CaptureSettingsReport | null;
  /** Why loading or the last save failed, as a sentence. */
  error: string | null;
  saving: boolean;
  load: () => Promise<void>;
  /** Saves and re-registers the shortcuts; the new report comes back. */
  save: (settings: CaptureSettings) => Promise<void>;
}

export const useCaptureSettingsStore = create<CaptureSettingsState>()(
  (set) => ({
    report: null,
    error: null,
    saving: false,
    load: async () => {
      try {
        set({ report: await captureSettingsGet(), error: null });
      } catch (error) {
        set({
          error: `The capture settings could not be read. ${messageOf(error)}`,
        });
      }
    },
    save: async (settings) => {
      set({ saving: true });
      try {
        set({ report: await captureSettingsSet(settings), error: null });
      } catch (error) {
        set({
          error: `The capture settings could not be saved. ${messageOf(error)}`,
        });
      } finally {
        set({ saving: false });
      }
    },
  })
);

/** The label of a capture shortcut for menus, "" when off or unbound. */
export const useCaptureShortcutLabel = (key: CaptureShortcutKey): string =>
  useCaptureSettingsStore((state) =>
    captureShortcutLabel(state.report?.settings ?? null, key, isMacPlatform())
  );

/** The same label outside React (command palette rows). */
export const captureShortcutLabelNow = (key: CaptureShortcutKey): string =>
  captureShortcutLabel(
    useCaptureSettingsStore.getState().report?.settings ?? null,
    key,
    isMacPlatform()
  );
