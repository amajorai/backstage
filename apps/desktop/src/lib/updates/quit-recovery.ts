// What is written on the way out. While an image editor is open it keeps a
// recovery copy at most every minute (`use-crash-recovery`); a quit writes
// what came after that, so the next start can offer all of it. A video saves
// by itself a moment after each edit; a quit does not wait for that moment.

import { logger } from "@/lib/logger";
import { saveRecovery } from "@/lib/revision-storage";
import { dirtyProjectTabs } from "@/lib/updates/unsaved-work";
import {
  holdsProject,
  isEditorStoreLoaded,
  peekEditorStore,
} from "@/stores/editor-store-registry";
import type { Page } from "@/stores/use-editor-store";
import { type ProjectTabEntry, useTabsStore } from "@/stores/use-tabs-store";
import { allOpenEditors } from "@/studio/lib/open-editors";

/** At most this long for the writes; then the app closes without the rest. */
export const QUIT_RECOVERY_MS = 5000;

/**
 * What an image tab holds right now. Nothing for the empty canvas of a
 * project that is still loading or could not be read: it must never replace
 * the project's recovery file. A tab whose editor was never shown (just
 * duplicated or reopened) still rests in its snapshot.
 */
const pagesOf = (tab: ProjectTabEntry): Page[] | undefined => {
  const store = peekEditorStore(tab.id);
  if (store && isEditorStoreLoaded(tab.id)) {
    return holdsProject(store) ? store.getState().pages : undefined;
  }
  return tab.snapshot?.pages;
};

/** The unsaved pages of each project, by project id. */
const unsavedProjects = (): Map<string, Page[]> => {
  const { activeTabId } = useTabsStore.getState();
  const projects = new Map<string, Page[]>();
  for (const tab of dirtyProjectTabs()) {
    const pages = pagesOf(tab);
    // A project has one recovery file. Open in two tabs with different
    // changes, the tab the user is on wins.
    if (pages && (tab.id === activeTabId || !projects.has(tab.thumbnailId))) {
      projects.set(tab.thumbnailId, pages);
    }
  }
  return projects;
};

/** Saves each video whose last edit is not on disk, also while it saves. */
const saveVideos = (): Promise<void>[] =>
  allOpenEditors()
    .map((editor) => editor.getState())
    .filter(({ dirty }) => dirty)
    .map(({ save }) => save());

/** Resolves when `work` ends either way, or after `ms`. */
const settled = (work: Promise<unknown>, ms: number): Promise<void> =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      logger.warn("[Recovery] Quit did not wait for every write");
      resolve();
    }, ms);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    work.then(done, done);
  });

/**
 * Writes the recovery copy of every image tab with unsaved changes and saves
 * every video with an edit that is not on disk. Never rejects and never takes longer than `limitMs`: nothing may hold a quit.
 */
export const saveOpenWork = async (
  limitMs = QUIT_RECOVERY_MS
): Promise<void> => {
  try {
    const writes: Promise<unknown>[] = [
      ...saveVideos(),
      ...[...unsavedProjects()].map(([projectId, pages]) =>
        saveRecovery(projectId, pages)
      ),
    ];
    if (writes.length > 0) {
      await settled(Promise.allSettled(writes), limitMs);
    }
  } catch (error) {
    logger.warn({ err: error }, "[Recovery] Open work not written at quit");
  }
};
