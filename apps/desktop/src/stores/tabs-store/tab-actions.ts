// Opening, closing, moving and naming tabs.
import { findVideoTab, makeVideoTab } from "@/stores/tab-descriptors";
import { visibleTabIds } from "@/stores/tab-splits";
import {
  createGalleryTab,
  liveSnapshot,
  makeProjectTab,
  type TabsStoreContext,
} from "@/stores/tabs-store/shared";
import type { ThumbnailItem } from "@/stores/use-gallery-store";
import { openSettings } from "@/stores/use-settings-dialog-store";
import type {
  PageId,
  PageTabEntry,
  ProjectTabEntry,
  TabEntry,
  TabsState,
} from "@/stores/use-tabs-store";

type Actions = Pick<
  TabsState,
  | "openTab"
  | "openTabBackground"
  | "openPageTab"
  | "openVideoTab"
  | "updateVideoTabName"
  | "closeVideoTabs"
  | "closeTab"
  | "closeOtherTabs"
  | "duplicateTab"
  | "reorderTabs"
  | "moveInStrip"
  | "reopenClosedTab"
  | "setActiveTab"
  | "updateTabName"
  | "markTabSaved"
  | "moveTabToProject"
  | "clearAllTabs"
>;

export const createTabActions = ({
  commit,
  get,
  persist,
  set,
}: TabsStoreContext): Actions => ({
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

    // Settings is a dialog over the window, never a tab: whatever asks
    // for the old page gets the dialog, and the tab on screen stays.
    if (page === "settings") {
      openSettings();
      return get().activeTabId ?? "";
    }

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
    const { tabs, splits } = get();
    const source = tabs.find((t) => t.id === tabId);
    if (!source || source.kind !== "project") {
      return;
    }

    // The copy starts from the source's live work. Store actions never
    // mutate pages or layers, so sharing them between two tabs is safe.
    const snapshot = liveSnapshot(source) ?? source.snapshot;

    const newTab: ProjectTabEntry = {
      kind: "project",
      id: crypto.randomUUID(),
      thumbnailId: source.thumbnailId,
      name: source.name,
      snapshot,
      savedHistoryIndex: source.savedHistoryIndex,
    };

    // After the source, or after its whole split; the copy opens on its own.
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

  moveTabToProject: (tabId, thumbnailId, name) => {
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === tabId && t.kind === "project" ? { ...t, thumbnailId, name } : t
      ),
    }));
    persist();
  },

  clearAllTabs: () => {
    const gallery = createGalleryTab();
    commit({ tabs: [gallery], splits: [], activeTabId: gallery.id });
  },
});
