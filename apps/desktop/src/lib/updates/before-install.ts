// Work that must be on disk before an update installs. On Windows the
// process exits inside `update.install()`, so nothing after that call runs:
// the open tabs, every video editor's pending autosave and the settings
// file are written first.

import { getStore } from "@tauri-apps/plugin-store";

// settings.json holds the settings and the open tabs (when the user keeps
// them). Every setter saves already; this makes sure nothing is in flight.
const saveSettingsFile = async (): Promise<void> => {
  const store = await getStore("settings.json");
  await store?.save();
};

const saveOpenTabs = async (): Promise<void> => {
  const { useTabsStore } = await import("@/stores/use-tabs-store");
  await useTabsStore.getState().savePersistedTabs();
};

// A video edit autosaves after a short delay; a pending one goes out now.
const saveVideoEdits = async (): Promise<void> => {
  const { allOpenEditors } = await import("@/studio/lib/open-editors");
  await Promise.allSettled(
    allOpenEditors().map((editor) => editor.getState().save())
  );
};

/** Runs every save; one that fails does not stop the others. */
export const flushBeforeInstall = async (): Promise<void> => {
  await Promise.allSettled([saveOpenTabs(), saveVideoEdits()]);
  await saveSettingsFile().catch(() => undefined);
};
