import { create } from "zustand";
import {
  leafOrder,
  type SplitDirection,
  type SplitOrientation,
} from "@/lib/split-tree";
import type { VideoTabTarget } from "@/stores/tab-descriptors";
import type { SplitGroup, SplitPaneOutcome } from "@/stores/tab-splits";
import { createPersistenceActions } from "@/stores/tabs-store/persistence";
import {
  createCommit,
  createGalleryTab,
  createPersist,
} from "@/stores/tabs-store/shared";
import { createSplitActions } from "@/stores/tabs-store/split-actions";
import { createTabActions } from "@/stores/tabs-store/tab-actions";
import type { EditorSnapshot } from "@/stores/use-editor-store";
import type { ThumbnailItem } from "@/stores/use-gallery-store";

// The set of full-screen "pages" that can each live in their own tab, exactly
// like a browser tab. Mirrors the `Page` union in App.tsx / use-navigation-store.
export type PageId =
  | "gallery"
  | "ai-generate"
  | "ai-projects"
  | "trash"
  | "settings"
  | "explore"
  | "my-channel"
  | "styles"
  | "archive";

export interface ProjectTabEntry {
  kind: "project";
  id: string;
  thumbnailId: string;
  name: string;
  snapshot: EditorSnapshot | null;
  savedHistoryIndex: number;
}

export interface PageTabEntry {
  kind: "page";
  id: string;
  page: PageId;
}

/**
 * A recording open in the video editor. The editor autosaves; what it could
 * not save is found when the tab closes (`tab-close.ts`).
 */
export interface VideoTabEntry {
  kind: "video";
  id: string;
  projectId: string;
  /** Absolute path of the project folder. */
  projectDir: string;
  name: string;
}

export type TabEntry = ProjectTabEntry | PageTabEntry | VideoTabEntry;

export interface TabsState {
  tabs: TabEntry[];
  activeTabId: string | null;
  closedTabs: TabEntry[];
  /** Tabs shown together. The strip keeps each split's tabs side by side. */
  splits: SplitGroup[];
  /** The tab that was active before the current one, when it is still open. */
  previousActiveTabId: string | null;

  openTab: (thumbnail: ThumbnailItem) => string;
  openTabBackground: (thumbnail: ThumbnailItem) => void;
  openPageTab: (page: PageId) => string;
  /** Opens (or focuses) the video tab of a recording. Returns the tab id. */
  openVideoTab: (
    target: VideoTabTarget,
    options?: { background?: boolean }
  ) => string;
  /** Keeps the label of a recording's tab in step with its new name. */
  updateVideoTabName: (projectId: string, name: string) => void;
  /** Closes every tab of a recording (it went to the trash). */
  closeVideoTabs: (projectId: string) => void;
  closeTab: (tabId: string) => void;
  closeOtherTabs: (tabId: string) => void;
  duplicateTab: (tabId: string) => void;
  reopenClosedTab: () => void;
  reorderTabs: (fromIndex: number, toIndex: number) => void;
  /**
   * Moves a loose tab, or the whole split a tab is in, in front of
   * `beforeTabId`, or to the end of the strip when that is null.
   */
  moveInStrip: (tabId: string, beforeTabId: string | null) => void;
  setActiveTab: (tabId: string) => void;
  updateTabName: (tabId: string, name: string) => void;
  markTabSaved: (tabId: string, historyIndex: number) => void;
  /** The tab goes on with another project ("Save as new"), its work included. */
  moveTabToProject: (tabId: string, thumbnailId: string, name: string) => void;
  clearAllTabs: () => void;

  /**
   * Shows `sourceTabId` on the `direction` side of `targetTabId`. Starts a
   * split when the target had none.
   */
  splitPane: (
    sourceTabId: string,
    targetTabId: string,
    direction: SplitDirection
  ) => SplitPaneOutcome;
  /** Adds a tab to a split as its last pane. */
  addTabToSplit: (splitId: string, tabId: string) => SplitPaneOutcome;
  /** Two panes of one split trade places. */
  swapSplitPanes: (firstTabId: string, secondTabId: string) => void;
  /** New reading order of a split's tabs; the pane shapes stay. */
  reorderSplitTabs: (splitId: string, order: string[]) => void;
  /** Takes one tab out of its split. The tab stays open. */
  removeFromSplit: (tabId: string) => void;
  /** Ends the split `tabId` is in. Every tab stays open. */
  unsplit: (tabId: string) => void;
  setSplitOrientation: (splitId: string, orientation: SplitOrientation) => void;
  /**
   * New shares for the branch at `path`. A divider drag passes
   * `persist: false` on each move and saves once at the end.
   */
  setSplitSizes: (
    splitId: string,
    path: number[],
    sizes: number[],
    options?: { persist?: boolean }
  ) => void;
  equalizeSplit: (splitId: string) => void;
  /**
   * The split shortcut: ends the active tab's split, or puts the tab used
   * before next to the active one.
   */
  toggleSplit: () => SplitPaneOutcome;

  savePersistedTabs: () => Promise<void>;
  restorePersistedTabs: () => Promise<void>;
}

export const useTabsStore = create<TabsState>()((set, get) => {
  // Seed with a single Home tab so the strip is never empty on first launch.
  const initialGallery = createGalleryTab();

  const commit = createCommit({ get, set });
  const persist = createPersist({ get, set });
  const context = { commit, get, persist, set };

  return {
    tabs: [initialGallery],
    activeTabId: initialGallery.id,
    closedTabs: [],
    splits: [],
    previousActiveTabId: null,
    ...createTabActions(context),
    ...createSplitActions(context),
    ...createPersistenceActions(context),
  };
});

/**
 * True when the image tab `tabId` has the focus. Every image tab keeps its
 * editor mounted, out of sight or unfocused in a split, so each editor's
 * window-level keyboard handlers check this before acting (B11). Only the
 * focused pane reacts to a shortcut.
 */
export const isEditorTabFocused = (tabId: string): boolean =>
  useTabsStore.getState().activeTabId === tabId;

/**
 * True when an image tab has changes that are not saved. A tab with a live
 * editor store is compared with its live history (`liveHistoryIndex`), one
 * whose editor never loaded with the snapshot it rests in.
 */
export const isTabDirty = (
  tab: TabEntry,
  liveHistoryIndex: number | undefined
): boolean => {
  if (tab.kind !== "project") {
    return false;
  }
  if (liveHistoryIndex !== undefined) {
    return liveHistoryIndex !== tab.savedHistoryIndex;
  }
  return (tab.snapshot?.historyIndex ?? -1) !== tab.savedHistoryIndex;
};

/** The order a split's tabs read in. */
export const splitTabOrder = (split: SplitGroup): string[] =>
  leafOrder(split.root);
