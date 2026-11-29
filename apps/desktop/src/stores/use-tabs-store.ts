import { load } from "@tauri-apps/plugin-store";
import { create } from "zustand";
import { logger } from "@/lib/logger";
import {
  equalizeNode,
  leafOrder,
  reassignLeaves,
  type SplitDirection,
  type SplitOrientation,
  setSizesAt,
  swapLeaves,
} from "@/lib/split-tree";
import {
  makeProjectTab as buildProjectTab,
  describeTab,
  findVideoTab,
  makePageTab,
  makeVideoTab,
  type PersistedTabDescriptor,
  restoreTabSlots,
  type VideoTabTarget,
} from "@/stores/tab-descriptors";
import {
  addToSplitIn,
  describeSplits,
  findSplit,
  orderTabs,
  reconcileSplits,
  removeFromSplitIn,
  resolveEditorTabId,
  restoreSplits,
  type SplitGroup,
  type SplitPaneOutcome,
  splitPaneIn,
  updateSplitRoot,
  visibleTabIds,
} from "@/stores/tab-splits";
import type { EditorSnapshot } from "@/stores/use-editor-store";
import { useEditorStore } from "@/stores/use-editor-store";
import type { ThumbnailItem } from "@/stores/use-gallery-store";

const TABS_STORE_NAME = "settings.json";
const PERSISTED_TABS_KEY = "persisted_open_tabs";
const PERSISTED_SPLITS_KEY = "persisted_tab_splits";
const PERSISTED_ACTIVE_KEY = "persisted_active_tab";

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

/** A recording open in the video editor. The editor autosaves, so it is never dirty. */
export interface VideoTabEntry {
  kind: "video";
  id: string;
  projectId: string;
  /** Absolute path of the project folder. */
  projectDir: string;
  name: string;
}

export type TabEntry = ProjectTabEntry | PageTabEntry | VideoTabEntry;

interface TabsState {
  tabs: TabEntry[];
  activeTabId: string | null;
  closedTabs: TabEntry[];
  /** Tabs shown together. The strip keeps each split's tabs side by side. */
  splits: SplitGroup[];
  /**
   * The image tab whose work is loaded in the editor. The editor is one
   * instance: this tab is live, every other image tab rests in its snapshot.
   */
  editorTabId: string | null;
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
  clearAllTabs: () => void;

  /**
   * Shows `sourceTabId` on the `direction` side of `targetTabId`. Starts a
   * split when the target had none. "one-image" means the split would hold
   * two images, which the single editor cannot show.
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

function captureSnapshot(savedHistoryIndex: number): EditorSnapshot {
  const s = useEditorStore.getState();
  return {
    pages: s.pages,
    activePageIndex: s.activePageIndex,
    layers: s.layers,
    activeLayerIds: s.activeLayerIds,
    activeTool: s.activeTool,
    canvasWidth: s.canvasWidth,
    canvasHeight: s.canvasHeight,
    brushSize: s.brushSize,
    brushColor: s.brushColor,
    brushOpacity: s.brushOpacity,
    magicSelectTolerance: s.magicSelectTolerance,
    historyPast: s.historyPast,
    historyFuture: s.historyFuture,
    historyIndex: s.historyIndex,
    showRulers: s.showRulers,
    showGrid: s.showGrid,
    userGuides: s.userGuides,
    savedHistoryIndex,
  };
}

function createGalleryTab(): PageTabEntry {
  return makePageTab(crypto.randomUUID(), "gallery");
}

function makeProjectTab(thumbnailId: string, name: string): ProjectTabEntry {
  return buildProjectTab(crypto.randomUUID(), thumbnailId, name);
}

// Returns `tabs` with the live editor state folded into the snapshot of the
// image tab loaded in the editor, so loading another image, or leaving the
// tab, never loses unsaved work.
function withEditorSnapshot(
  tabs: TabEntry[],
  editorTabId: string | null
): TabEntry[] {
  if (!editorTabId) {
    return tabs;
  }
  const current = tabs.find((t) => t.id === editorTabId);
  if (!current || current.kind !== "project") {
    return tabs;
  }
  const snapshot = captureSnapshot(current.savedHistoryIndex);
  return tabs.map((t) => (t.id === editorTabId ? { ...t, snapshot } : t));
}

interface StripChange {
  tabs?: TabEntry[];
  splits?: SplitGroup[];
  activeTabId?: string | null;
  closedTabs?: TabEntry[];
}

export const useTabsStore = create<TabsState>()((set, get) => {
  // Seed with a single Home tab so the strip is never empty on first launch.
  const initialGallery = createGalleryTab();

  // Every change of tabs, splits or the active tab ends here. It keeps the
  // rules that used to be repeated per action: splits only hold open tabs,
  // their tabs sit together in the strip, and the image leaving the editor
  // (or the foreground) is snapshotted first.
  const commit = (change: StripChange): void => {
    const prev = get();
    const rawTabs = change.tabs ?? prev.tabs;
    const splits = reconcileSplits(change.splits ?? prev.splits, rawTabs);
    const candidate =
      change.activeTabId === undefined ? prev.activeTabId : change.activeTabId;
    const activeTabId = rawTabs.some((t) => t.id === candidate)
      ? candidate
      : (rawTabs[0]?.id ?? null);
    const editorTabId = resolveEditorTabId(
      rawTabs,
      splits,
      activeTabId,
      prev.editorTabId
    );
    const leaving =
      editorTabId !== prev.editorTabId || activeTabId !== prev.activeTabId;
    const tabs = orderTabs(
      leaving ? withEditorSnapshot(rawTabs, prev.editorTabId) : rawTabs,
      splits
    );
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
      editorTabId,
      previousActiveTabId,
      ...(change.closedTabs ? { closedTabs: change.closedTabs } : {}),
    });
  };

  const persist = (): void => {
    get()
      .savePersistedTabs()
      .catch(() => undefined);
  };

  return {
    tabs: [initialGallery],
    activeTabId: initialGallery.id,
    closedTabs: [],
    splits: [],
    editorTabId: null,
    previousActiveTabId: null,

    openTab: (thumbnail: ThumbnailItem) => {
      const { tabs } = get();

      const existing = tabs.find(
        (t) => t.kind === "project" && t.thumbnailId === thumbnail.id
      );
      if (existing) {
        get().setActiveTab(existing.id);
        return existing.id;
      }

      const newTab = makeProjectTab(thumbnail.id, thumbnail.name);
      commit({ tabs: [...tabs, newTab], activeTabId: newTab.id });
      persist();
      return newTab.id;
    },

    openTabBackground: (thumbnail: ThumbnailItem) => {
      const { tabs } = get();
      const existing = tabs.find(
        (t) => t.kind === "project" && t.thumbnailId === thumbnail.id
      );
      if (existing) {
        return;
      }

      const newTab = makeProjectTab(thumbnail.id, thumbnail.name);
      commit({ tabs: [...tabs, newTab] });
      persist();
    },

    openPageTab: (page: PageId) => {
      const { tabs } = get();

      // Focus an existing page tab rather than opening a duplicate.
      const existing = tabs.find((t) => t.kind === "page" && t.page === page);
      if (existing) {
        get().setActiveTab(existing.id);
        return existing.id;
      }

      const newTab: PageTabEntry = {
        kind: "page",
        id: crypto.randomUUID(),
        page,
      };
      commit({ tabs: [...tabs, newTab], activeTabId: newTab.id });
      persist();
      return newTab.id;
    },

    openVideoTab: (target, options) => {
      const { tabs } = get();
      const existing = findVideoTab(tabs, target.projectId);
      if (existing) {
        if (!options?.background) {
          get().setActiveTab(existing.id);
        }
        return existing.id;
      }
      const newTab = makeVideoTab(crypto.randomUUID(), target);
      commit({
        tabs: [...tabs, newTab],
        ...(options?.background ? {} : { activeTabId: newTab.id }),
      });
      persist();
      return newTab.id;
    },

    updateVideoTabName: (projectId, name) => {
      const tab = findVideoTab(get().tabs, projectId);
      if (!tab || tab.name === name) {
        return;
      }
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.kind === "video" && t.projectId === projectId ? { ...t, name } : t
        ),
      }));
      persist();
    },

    closeVideoTabs: (projectId) => {
      for (const tab of get().tabs) {
        if (tab.kind === "video" && tab.projectId === projectId) {
          get().closeTab(tab.id);
        }
      }
      // Never offer a trashed recording in "Reopen closed tab".
      set((s) => ({
        closedTabs: s.closedTabs.filter(
          (t) => !(t.kind === "video" && t.projectId === projectId)
        ),
      }));
    },

    closeTab: (tabId: string) => {
      const { tabs, activeTabId, closedTabs, splits } = get();
      const tabIndex = tabs.findIndex((t) => t.id === tabId);
      if (tabIndex === -1) {
        return;
      }

      const closingTab = tabs[tabIndex];
      const newClosedTabs = [closingTab, ...closedTabs].slice(0, 10);
      const newTabs = tabs.filter((t) => t.id !== tabId);

      // Never leave the strip empty — fall back to a fresh Home tab.
      if (newTabs.length === 0) {
        const gallery = createGalleryTab();
        commit({
          tabs: [gallery],
          activeTabId: gallery.id,
          closedTabs: newClosedTabs,
        });
        persist();
        return;
      }

      if (activeTabId === tabId) {
        // A closed pane hands the focus to its neighbour in the split, so
        // the rest of the split stays on screen.
        const mates = visibleTabIds(splits, tabId);
        const mateIndex = mates.indexOf(tabId);
        const mateId =
          mates.length > 1
            ? (mates[mateIndex + 1] ?? mates[mateIndex - 1])
            : undefined;
        const newActive =
          newTabs.find((t) => t.id === mateId) ??
          newTabs[Math.max(0, tabIndex - 1)];
        if (newActive.kind === "project") {
          useEditorStore
            .getState()
            .resetHistoryIndex(newActive.savedHistoryIndex);
        }
        commit({
          tabs: newTabs,
          activeTabId: newActive.id,
          closedTabs: newClosedTabs,
        });
      } else {
        commit({ tabs: newTabs, closedTabs: newClosedTabs });
      }

      persist();
    },

    closeOtherTabs: (tabId: string) => {
      const { tabs, closedTabs } = get();
      const tabToKeep = tabs.find((t) => t.id === tabId);
      if (!tabToKeep) {
        return;
      }
      const closing = tabs.filter((t) => t.id !== tabId);
      const newClosedTabs = [...closing, ...closedTabs].slice(0, 10);
      commit({
        tabs: [tabToKeep],
        activeTabId: tabId,
        closedTabs: newClosedTabs,
      });
      persist();
    },

    duplicateTab: (tabId: string) => {
      const { tabs, editorTabId, splits } = get();
      const source = tabs.find((t) => t.id === tabId);
      if (!source || source.kind !== "project") {
        return;
      }

      let snapshot: EditorSnapshot | null = null;
      if (tabId === editorTabId) {
        snapshot = captureSnapshot(source.savedHistoryIndex);
      } else if (source.snapshot) {
        snapshot = JSON.parse(JSON.stringify(source.snapshot));
      }

      const newTab: ProjectTabEntry = {
        kind: "project",
        id: crypto.randomUUID(),
        thumbnailId: source.thumbnailId,
        name: source.name,
        snapshot,
        savedHistoryIndex: source.savedHistoryIndex,
      };

      // After the source, or after its whole split: two images cannot share
      // a split, so the copy opens on its own.
      const lastMate = visibleTabIds(splits, tabId).at(-1) ?? tabId;
      const anchorIndex = tabs.findIndex((t) => t.id === lastMate);
      const newTabs = [
        ...tabs.slice(0, anchorIndex + 1),
        newTab,
        ...tabs.slice(anchorIndex + 1),
      ];

      commit({ tabs: newTabs, activeTabId: newTab.id });
      persist();
    },

    reorderTabs: (fromIndex: number, toIndex: number) => {
      if (fromIndex === toIndex) {
        return;
      }
      const tabs = [...get().tabs];
      const [moved] = tabs.splice(fromIndex, 1);
      if (!moved) {
        return;
      }
      tabs.splice(toIndex, 0, moved);
      commit({ tabs });
      persist();
    },

    moveInStrip: (tabId, beforeTabId) => {
      const { tabs, splits } = get();
      if (!tabs.some((t) => t.id === tabId)) {
        return;
      }
      const moving = new Set(visibleTabIds(splits, tabId));
      if (beforeTabId !== null && moving.has(beforeTabId)) {
        return;
      }
      // In front of a split means in front of its first tab.
      const anchorId =
        beforeTabId === null
          ? null
          : (visibleTabIds(splits, beforeTabId)[0] ?? beforeTabId);
      const moved = tabs.filter((t) => moving.has(t.id));
      const rest = tabs.filter((t) => !moving.has(t.id));
      const at =
        anchorId === null ? -1 : rest.findIndex((t) => t.id === anchorId);
      const next =
        at === -1
          ? [...rest, ...moved]
          : [...rest.slice(0, at), ...moved, ...rest.slice(at)];
      if (next.every((t, index) => t.id === tabs[index]?.id)) {
        return;
      }
      commit({ tabs: next });
      persist();
    },

    reopenClosedTab: () => {
      const { closedTabs, tabs } = get();
      if (closedTabs.length === 0) {
        return;
      }

      const [tabToReopen, ...remainingClosed] = closedTabs;
      const newTab: TabEntry = {
        ...tabToReopen,
        id: crypto.randomUUID(),
      };

      commit({
        tabs: [...tabs, newTab],
        activeTabId: newTab.id,
        closedTabs: remainingClosed,
      });
      persist();
    },

    setActiveTab: (tabId: string) => {
      const { tabs, activeTabId } = get();
      if (activeTabId === tabId) {
        return;
      }
      if (!tabs.some((t) => t.id === tabId)) {
        return;
      }
      commit({ activeTabId: tabId });
      persist();
    },

    updateTabName: (tabId: string, name: string) => {
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === tabId && t.kind === "project" ? { ...t, name } : t
        ),
      }));
    },

    markTabSaved: (tabId: string, historyIndex: number) => {
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === tabId && t.kind === "project"
            ? { ...t, savedHistoryIndex: historyIndex }
            : t
        ),
      }));
    },

    clearAllTabs: () => {
      const gallery = createGalleryTab();
      commit({ tabs: [gallery], splits: [], activeTabId: gallery.id });
    },

    splitPane: (sourceTabId, targetTabId, direction) => {
      const { tabs, splits } = get();
      const result = splitPaneIn(
        splits,
        tabs,
        sourceTabId,
        targetTabId,
        direction,
        () => crypto.randomUUID()
      );
      if (result.outcome !== "ok") {
        return result.outcome;
      }
      commit({ splits: result.splits, activeTabId: sourceTabId });
      persist();
      return "ok";
    },

    addTabToSplit: (splitId, tabId) => {
      const { tabs, splits } = get();
      const result = addToSplitIn(splits, tabs, splitId, tabId);
      if (result.outcome !== "ok") {
        return result.outcome;
      }
      commit({ splits: result.splits, activeTabId: tabId });
      persist();
      return "ok";
    },

    swapSplitPanes: (firstTabId, secondTabId) => {
      const { splits } = get();
      const split = findSplit(splits, firstTabId);
      if (!split || split !== findSplit(splits, secondTabId)) {
        return;
      }
      if (firstTabId === secondTabId) {
        return;
      }
      commit({
        splits: updateSplitRoot(splits, split.id, (root) =>
          swapLeaves(root, firstTabId, secondTabId)
        ),
      });
      persist();
    },

    reorderSplitTabs: (splitId, order) => {
      commit({
        splits: updateSplitRoot(get().splits, splitId, (root) =>
          reassignLeaves(root, order)
        ),
      });
      persist();
    },

    removeFromSplit: (tabId) => {
      const { splits } = get();
      if (!findSplit(splits, tabId)) {
        return;
      }
      commit({ splits: removeFromSplitIn(splits, tabId) });
      persist();
    },

    unsplit: (tabId) => {
      const { splits } = get();
      const split = findSplit(splits, tabId);
      if (!split) {
        return;
      }
      commit({ splits: splits.filter((s) => s !== split) });
      persist();
    },

    setSplitOrientation: (splitId, orientation) => {
      commit({
        splits: updateSplitRoot(get().splits, splitId, (root) => ({
          ...root,
          orientation,
        })),
      });
      persist();
    },

    setSplitSizes: (splitId, path, sizes, options) => {
      // Sizes never change who is in a split, so the strip rules need no run.
      set((s) => ({
        splits: s.splits.map((split) => {
          if (split.id !== splitId) {
            return split;
          }
          const root = setSizesAt(split.root, path, sizes);
          return root.type === "branch" ? { id: split.id, root } : split;
        }),
      }));
      if (options?.persist !== false) {
        persist();
      }
    },

    equalizeSplit: (splitId) => {
      commit({
        splits: updateSplitRoot(get().splits, splitId, equalizeNode),
      });
      persist();
    },

    toggleSplit: () => {
      const { tabs, splits, activeTabId, previousActiveTabId } = get();
      if (!activeTabId) {
        return "unchanged";
      }
      if (findSplit(splits, activeTabId)) {
        get().unsplit(activeTabId);
        return "ok";
      }
      // The tab used before, else the neighbour in the strip.
      const index = tabs.findIndex((t) => t.id === activeTabId);
      const partner =
        tabs.find((t) => t.id === previousActiveTabId) ??
        tabs[index + 1] ??
        tabs[index - 1];
      if (!partner || partner.id === activeTabId) {
        return "unchanged";
      }
      const partnerSplit = findSplit(splits, partner.id);
      if (partnerSplit) {
        return get().addTabToSplit(partnerSplit.id, activeTabId);
      }
      const result = splitPaneIn(
        splits,
        tabs,
        partner.id,
        activeTabId,
        "right",
        () => crypto.randomUUID()
      );
      if (result.outcome !== "ok") {
        return result.outcome;
      }
      commit({ splits: result.splits });
      persist();
      return "ok";
    },

    savePersistedTabs: async () => {
      try {
        const { useAppSettingsStore } = await import(
          "@/stores/use-app-settings-store"
        );
        if (!useAppSettingsStore.getState().persistTabs) {
          return;
        }
        const { tabs, splits, activeTabId } = get();
        const descriptors: PersistedTabDescriptor[] = tabs.map(describeTab);
        const store = await load(TABS_STORE_NAME, {
          autoSave: true,
          defaults: {},
        });
        await store.set(PERSISTED_TABS_KEY, descriptors);
        await store.set(PERSISTED_SPLITS_KEY, describeSplits(tabs, splits));
        await store.set(
          PERSISTED_ACTIVE_KEY,
          tabs.findIndex((t) => t.id === activeTabId)
        );
        await store.save();
      } catch (error) {
        logger.error({ err: error }, "[Tabs] Failed to persist tabs");
      }
    },

    restorePersistedTabs: async () => {
      try {
        const { useAppSettingsStore } = await import(
          "@/stores/use-app-settings-store"
        );
        if (!useAppSettingsStore.getState().persistTabs) {
          return;
        }

        const store = await load(TABS_STORE_NAME, {
          autoSave: false,
          defaults: {},
        });
        const raw = await store.get<unknown>(PERSISTED_TABS_KEY);
        if (!Array.isArray(raw) || raw.length === 0) {
          return;
        }
        const rawSplits = await store.get<unknown>(PERSISTED_SPLITS_KEY);
        const rawActive = await store.get<unknown>(PERSISTED_ACTIVE_KEY);

        const { useGalleryStore } = await import("@/stores/use-gallery-store");
        const { thumbnails } = useGalleryStore.getState();
        const { useRecordingsStore } = await import(
          "@/stores/use-recordings-store"
        );
        const recordings = useRecordingsStore.getState();

        const slots = restoreTabSlots(raw, {
          thumbnailName: (id) => thumbnails.find((t) => t.id === id)?.name,
          // Before the library has loaded every recording is kept: the
          // editor itself says so when one is gone.
          hasRecording: (projectId) =>
            !recordings.isLoaded || recordings.isActive(projectId),
          createId: () => crypto.randomUUID(),
        });
        const restored = slots.filter((tab): tab is TabEntry => tab !== null);

        if (restored.length > 0) {
          const wasActive =
            typeof rawActive === "number" ? slots[rawActive] : undefined;
          commit({
            tabs: restored,
            splits: restoreSplits(rawSplits, slots, () => crypto.randomUUID()),
            activeTabId: (wasActive ?? restored[0]).id,
          });
        }
      } catch (error) {
        logger.error({ err: error }, "[Tabs] Failed to restore tabs");
      }
    },
  };
});

/**
 * True when the active tab is a project tab, i.e. the image editor has the
 * focus. The editor stays mounted behind page tabs and can sit unfocused in a
 * split, so its window-level keyboard handlers must check this before acting
 * (B11).
 */
export const isEditorTabActive = (): boolean => {
  const { tabs, activeTabId } = useTabsStore.getState();
  return tabs.find((t) => t.id === activeTabId)?.kind === "project";
};

/**
 * True when an image tab has changes that are not saved. The tab loaded in
 * the editor is compared with the live history, every other one with the
 * snapshot it rests in.
 */
export const isTabDirty = (
  tab: TabEntry,
  editorTabId: string | null,
  liveHistoryIndex: number
): boolean => {
  if (tab.kind !== "project") {
    return false;
  }
  if (tab.id === editorTabId) {
    return liveHistoryIndex !== tab.savedHistoryIndex;
  }
  return (tab.snapshot?.historyIndex ?? -1) !== tab.savedHistoryIndex;
};

/** The order a split's tabs read in. */
export const splitTabOrder = (split: SplitGroup): string[] =>
  leafOrder(split.root);
