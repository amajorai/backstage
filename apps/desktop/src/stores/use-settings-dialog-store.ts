import { create } from "zustand";
import {
  readLastSettingsTab,
  type SettingsTabId,
  saveLastSettingsTab,
  settingsTabFor,
} from "@/lib/settings-tabs";

interface SettingsDialogStore {
  open: boolean;
  /** The tab on show; remembered between openings and app starts. */
  tab: SettingsTabId;
  /**
   * Opens Settings. With a tab, or an old section name, it opens there;
   * without one, on the tab that was open last.
   */
  openSettings: (tab?: string) => void;
  closeSettings: () => void;
  setTab: (tab: SettingsTabId) => void;
}

/**
 * Settings is one dialog over the whole window. Everything that opens it
 * (the Home toolbar, the editor header, the command palette, the "+" menu,
 * the links on pages that need a key) goes through this store.
 */
export const useSettingsDialogStore = create<SettingsDialogStore>(
  (set, get) => ({
    open: false,
    tab: readLastSettingsTab(),
    openSettings: (name) => {
      const tab = settingsTabFor(name) ?? get().tab;
      saveLastSettingsTab(tab);
      set({ open: true, tab });
    },
    closeSettings: () => set({ open: false }),
    setTab: (tab) => {
      saveLastSettingsTab(tab);
      set({ tab });
    },
  })
);

/** For callers outside React, and as a plain click handler. */
export const openSettings = (tab?: string): void =>
  useSettingsDialogStore.getState().openSettings(tab);
