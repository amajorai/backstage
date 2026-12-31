// What the groups of tab actions share: making tabs, and the one way in which
// a change reaches the store.
import type { StoreApi } from "zustand";
import {
  captureEditorSnapshot,
  disposeEditorStore,
  holdsProject,
  isEditorStoreLoaded,
  peekEditorStore,
} from "@/stores/editor-store-registry";
import {
  makeProjectTab as buildProjectTab,
  findVideoTab,
  makePageTab,
} from "@/stores/tab-descriptors";
import {
  orderTabs,
  reconcileSplits,
  type SplitGroup,
} from "@/stores/tab-splits";
import type { EditorSnapshot } from "@/stores/use-editor-store";
import type {
  PageTabEntry,
  ProjectTabEntry,
  TabEntry,
  TabsState,
} from "@/stores/use-tabs-store";

/**
 * The live state of an image tab, or null when its editor never loaded, is
 * still loading, or could not open the project. The store exists from the
 * first render, before the editor starts loading: its empty canvas is not
 * the project, and a tab that rests in it would save it over the project.
 */
export function liveSnapshot(tab: ProjectTabEntry): EditorSnapshot | null {
  const store = peekEditorStore(tab.id);
  return store && isEditorStoreLoaded(tab.id) && holdsProject(store)
    ? captureEditorSnapshot(store.getState(), tab.savedHistoryIndex)
    : null;
}

export function createGalleryTab(): PageTabEntry {
  return makePageTab(crypto.randomUUID(), "gallery");
}

export function makeProjectTab(
  thumbnailId: string,
  name: string
): ProjectTabEntry {
  return buildProjectTab(crypto.randomUUID(), thumbnailId, name);
}

// An image tab that leaves the strip rests in a snapshot of its live state,
// so "Reopen closed tab" brings back the work as it was at closing.
function withClosingSnapshot(tab: TabEntry, leaving: Set<string>): TabEntry {
  if (tab.kind !== "project" || !leaving.has(tab.id)) {
    return tab;
  }
  const snapshot = liveSnapshot(tab);
  return snapshot ? { ...tab, snapshot } : tab;
}

/**
 * A recording and a page have one tab at most: two editors of one recording
 * would save over each other. Such a tab is not offered for reopening while
 * it is open again. An image may be open in two tabs.
 */
function isOpenAgain(closed: TabEntry, tabs: readonly TabEntry[]): boolean {
  if (closed.kind === "video") {
    return findVideoTab(tabs, closed.projectId) !== undefined;
  }
  return (
    closed.kind === "page" &&
    tabs.some((tab) => tab.kind === "page" && tab.page === closed.page)
  );
}

interface StripChange {
  tabs?: TabEntry[];
  splits?: SplitGroup[];
  activeTabId?: string | null;
  closedTabs?: TabEntry[];
}

interface StoreAccess {
  get: StoreApi<TabsState>["getState"];
  set: StoreApi<TabsState>["setState"];
}

/** What every group of tab actions works with. */
export interface TabsStoreContext extends StoreAccess {
  commit: (change: StripChange) => void;
  persist: () => void;
}

// Every change of tabs, splits or the active tab ends here. It keeps the
// rules that used to be repeated per action: splits only hold open tabs,
// their tabs sit together in the strip, and an image tab that is closed
// is snapshotted for reopening and then frees its editor store. The closed
// tabs hold no recording or page that is open.
export const createCommit =
  ({ get, set }: StoreAccess) =>
  (change: StripChange): void => {
    const prev = get();
    const rawTabs = change.tabs ?? prev.tabs;
    const kept = new Set(rawTabs.map((t) => t.id));
    const leaving = new Set(
      prev.tabs.filter((t) => !kept.has(t.id)).map((t) => t.id)
    );
    const closedTabs = (change.closedTabs ?? prev.closedTabs)
      .filter((t) => !isOpenAgain(t, rawTabs))
      .map((t) => withClosingSnapshot(t, leaving));
    const splits = reconcileSplits(change.splits ?? prev.splits, rawTabs);
    const candidate =
      change.activeTabId === undefined ? prev.activeTabId : change.activeTabId;
    const activeTabId = rawTabs.some((t) => t.id === candidate)
      ? candidate
      : (rawTabs[0]?.id ?? null);
    const tabs = orderTabs(rawTabs, splits);
    let previousActiveTabId =
      activeTabId === prev.activeTabId
        ? prev.previousActiveTabId
        : prev.activeTabId;
    if (
      previousActiveTabId === activeTabId ||
      !tabs.some((t) => t.id === previousActiveTabId)
    ) {
      previousActiveTabId = null;
    }
    set({
      tabs,
      splits,
      activeTabId,
      previousActiveTabId,
      closedTabs,
    });
    for (const tabId of leaving) {
      disposeEditorStore(tabId);
    }
  };

/** Saves the strip in the background. A failed save is logged there. */
export const createPersist =
  ({ get }: StoreAccess) =>
  (): void => {
    get()
      .savePersistedTabs()
      .catch(() => undefined);
  };
