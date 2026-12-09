// Unsaved work before an update restarts the app. "Unsaved" is the same
// check as the dot on a tab (`isTabDirty` compares the live history index with
// the saved one), plus a recording or another job (`running-jobs`) that is
// still running. Saving goes through each image editor's own save
// (`handleSave`), registered here once the editor has loaded its project, so
// a restart saves exactly like Ctrl+S does.

import { useEffect } from "react";
import { runningJob } from "@/lib/updates/running-jobs";
import { useLiveHistoryIndexes } from "@/stores/editor-store-registry";
import {
  isTabDirty,
  type ProjectTabEntry,
  useTabsStore,
} from "@/stores/use-tabs-store";
import { recorderStore } from "@/studio/stores/recorder-store";

/** Saves one image tab; true when the save went through. */
export type ProjectSaver = () => Promise<boolean>;

const savers = new Map<string, ProjectSaver>();

/** Called by each image editor; returns the function that removes it. */
export const registerProjectSaver = (
  tabId: string,
  save: ProjectSaver
): (() => void) => {
  savers.set(tabId, save);
  return () => {
    if (savers.get(tabId) === save) {
      savers.delete(tabId);
    }
  };
};

/**
 * Registers an image editor's own save (true when saved) while it is
 * mounted, so a restart to update saves the tab exactly like Ctrl+S. Pass
 * null while the editor still loads: its save would write what it holds
 * before the project arrived.
 */
export const useProjectSaver = (
  tabId: string,
  save: ProjectSaver | null
): void => {
  useEffect(
    () => (save ? registerProjectSaver(tabId, save) : undefined),
    [tabId, save]
  );
};

/** Image tabs with changes that are not saved, as the tab strip marks them. */
export const dirtyProjectTabs = (): ProjectTabEntry[] => {
  const live = useLiveHistoryIndexes.getState();
  return useTabsStore
    .getState()
    .tabs.filter(
      (tab): tab is ProjectTabEntry =>
        tab.kind === "project" && isTabDirty(tab, live[tab.id])
    );
};

// A recording in these phases has frames that are not in a project yet.
const ACTIVE_RECORDING = new Set([
  "countdown",
  "recording",
  "paused",
  "finishing",
]);

export const recordingInProgress = (): boolean =>
  ACTIVE_RECORDING.has(recorderStore.getState().phase);

/**
 * What must finish before a restart, as the user would name it: a
 * recording or another running job (an export, an AI generation). Saving
 * cannot help with these; the user waits for them.
 */
export const busyWith = (): string | null =>
  recordingInProgress() ? "A recording" : runningJob();

/** Anything a restart or quit could lose. */
export const hasUnsavedWork = (): boolean =>
  busyWith() !== null || dirtyProjectTabs().length > 0;

const SAVER_WAIT_MS = 10_000;
const SAVER_POLL_MS = 100;

/**
 * The saver of a tab whose editor has not mounted yet (a duplicated tab
 * never shown): bring the tab forward so its editor mounts and registers.
 */
const saverFor = async (tabId: string): Promise<ProjectSaver | null> => {
  const ready = savers.get(tabId);
  if (ready) {
    return ready;
  }
  useTabsStore.getState().setActiveTab(tabId);
  const deadline = Date.now() + SAVER_WAIT_MS;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, SAVER_POLL_MS));
    const saver = savers.get(tabId);
    if (saver) {
      return saver;
    }
  }
  return null;
};

const saveEach = async (): Promise<boolean> => {
  for (const tab of dirtyProjectTabs()) {
    const save = await saverFor(tab.id);
    if (!(save && (await save().catch(() => false)))) {
      return false;
    }
  }
  return dirtyProjectTabs().length === 0;
};

/**
 * Saves every dirty image tab, one after the other. True only when all of
 * them are saved afterwards; a recording or a running job is never ended
 * for the user, so it always means false. When it stops early, the tab the
 * user was on comes back to the front.
 */
export const saveAllUnsaved = async (): Promise<boolean> => {
  if (busyWith() !== null) {
    return false;
  }
  const tabs = useTabsStore.getState();
  const original = tabs.activeTabId;
  const saved = await saveEach();
  if (!saved && original && useTabsStore.getState().activeTabId !== original) {
    tabs.setActiveTab(original);
  }
  return saved;
};
