import { load } from "@tauri-apps/plugin-store";
import { create } from "zustand";
import { logger } from "@/lib/logger";
import {
  makeProjectTab as buildProjectTab,
  describeTab,
  findVideoTab,
  makePageTab,
  makeVideoTab,
  type PersistedTabDescriptor,
  restoreTabs,
  type VideoTabTarget,
} from "@/stores/tab-descriptors";
import type { EditorSnapshot } from "@/stores/use-editor-store";
import { useEditorStore } from "@/stores/use-editor-store";
import type { ThumbnailItem } from "@/stores/use-gallery-store";

const TABS_STORE_NAME = "settings.json";
const PERSISTED_TABS_KEY = "persisted_open_tabs";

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
  setActiveTab: (tabId: string) => void;
  updateTabName: (tabId: string, name: string) => void;
  markTabSaved: (tabId: string, historyIndex: number) => void;
  clearAllTabs: () => void;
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

// Returns `tabs` with the live editor state folded into the currently-active
// project tab's snapshot, so switching away never loses unsaved work. Page tabs
// (and "no active tab") have no editor state, so the list is returned untouched.
function withActiveSnapshot(
  tabs: TabEntry[],
  activeTabId: string | null
): TabEntry[] {
  if (!activeTabId) return tabs;
  const current = tabs.find((t) => t.id === activeTabId);
  if (!current || current.kind !== "project") return tabs;
  const snapshot = captureSnapshot(current.savedHistoryIndex);
  return tabs.map((t) => (t.id === activeTabId ? { ...t, snapshot } : t));
}

export const useTabsStore = create<TabsState>()((set, get) => {
  // Seed with a single Home tab so the strip is never empty on first launch.
  const initialGallery = createGalleryTab();

  return {
    tabs: [initialGallery],
    activeTabId: initialGallery.id,
    closedTabs: [],

    openTab: (thumbnail: ThumbnailItem) => {
      const { tabs, activeTabId } = get();

      const existing = tabs.find(
        (t) => t.kind === "project" && t.thumbnailId === thumbnail.id
      );
      if (existing) {
        get().setActiveTab(existing.id);
        return existing.id;
      }

      const newTab = makeProjectTab(thumbnail.id, thumbnail.name);
      set({
        tabs: [...withActiveSnapshot(tabs, activeTabId), newTab],
        activeTabId: newTab.id,
      });

      void get().savePersistedTabs();
      return newTab.id;
    },

    openTabBackground: (thumbnail: ThumbnailItem) => {
      const { tabs, activeTabId } = get();
      const existing = tabs.find(
        (t) => t.kind === "project" && t.thumbnailId === thumbnail.id
      );
      if (existing) return;

      const newTab = makeProjectTab(thumbnail.id, thumbnail.name);
      set({ tabs: [...withActiveSnapshot(tabs, activeTabId), newTab] });
      void get().savePersistedTabs();
    },

    openPageTab: (page: PageId) => {
      const { tabs, activeTabId } = get();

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
      set({
        tabs: [...withActiveSnapshot(tabs, activeTabId), newTab],
        activeTabId: newTab.id,
      });

      void get().savePersistedTabs();
      return newTab.id;
    },

    openVideoTab: (target, options) => {
      const { tabs, activeTabId } = get();
      const existing = findVideoTab(tabs, target.projectId);
      if (existing) {
        if (!options?.background) {
          get().setActiveTab(existing.id);
        }
        return existing.id;
      }
      const newTab = makeVideoTab(crypto.randomUUID(), target);
      set({
        tabs: [...withActiveSnapshot(tabs, activeTabId), newTab],
        ...(options?.background ? {} : { activeTabId: newTab.id }),
      });
      void get().savePersistedTabs();
      return newTab.id;
    },

    updateVideoTabName: (projectId, name) => {
      const tab = findVideoTab(get().tabs, projectId);
      if (!tab || tab.name === name) return;
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.kind === "video" && t.projectId === projectId ? { ...t, name } : t
        ),
      }));
      void get().savePersistedTabs();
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
      const { tabs, activeTabId, closedTabs } = get();
      const tabIndex = tabs.findIndex((t) => t.id === tabId);
      if (tabIndex === -1) return;

      const closingTab = tabs[tabIndex];
      const newClosedTabs = [closingTab, ...closedTabs].slice(0, 10);
      const newTabs = tabs.filter((t) => t.id !== tabId);

      // Never leave the strip empty — fall back to a fresh Home tab.
      if (newTabs.length === 0) {
        const gallery = createGalleryTab();
        set({
          tabs: [gallery],
          activeTabId: gallery.id,
          closedTabs: newClosedTabs,
        });
        void get().savePersistedTabs();
        return;
      }

      if (activeTabId === tabId) {
        const newActive = newTabs[Math.max(0, tabIndex - 1)];
        if (newActive.kind === "project") {
          useEditorStore
            .getState()
            .resetHistoryIndex(newActive.savedHistoryIndex);
        }
        set({
          tabs: newTabs,
          activeTabId: newActive.id,
          closedTabs: newClosedTabs,
        });
      } else {
        set({ tabs: newTabs, closedTabs: newClosedTabs });
      }

      void get().savePersistedTabs();
    },

    closeOtherTabs: (tabId: string) => {
      const { tabs, closedTabs } = get();
      const tabToKeep = tabs.find((t) => t.id === tabId);
      if (!tabToKeep) return;
      const closing = tabs.filter((t) => t.id !== tabId);
      const newClosedTabs = [...closing, ...closedTabs].slice(0, 10);
      set({ tabs: [tabToKeep], activeTabId: tabId, closedTabs: newClosedTabs });
      void get().savePersistedTabs();
    },

    duplicateTab: (tabId: string) => {
      const { tabs, activeTabId } = get();
      const source = tabs.find((t) => t.id === tabId);
      if (!source || source.kind !== "project") return;

      const snapshot =
        tabId === activeTabId
          ? captureSnapshot(source.savedHistoryIndex)
          : source.snapshot
            ? JSON.parse(JSON.stringify(source.snapshot))
            : null;

      const newTab: ProjectTabEntry = {
        kind: "project",
        id: crypto.randomUUID(),
        thumbnailId: source.thumbnailId,
        name: source.name,
        snapshot,
        savedHistoryIndex: source.savedHistoryIndex,
      };

      const withSnapshot = withActiveSnapshot(tabs, activeTabId);
      const sourceIndex = withSnapshot.findIndex((t) => t.id === tabId);
      const newTabs = [
        ...withSnapshot.slice(0, sourceIndex + 1),
        newTab,
        ...withSnapshot.slice(sourceIndex + 1),
      ];

      set({ tabs: newTabs, activeTabId: newTab.id });
      void get().savePersistedTabs();
    },

    reorderTabs: (fromIndex: number, toIndex: number) => {
      if (fromIndex === toIndex) return;
      set((s) => {
        const tabs = [...s.tabs];
        const [moved] = tabs.splice(fromIndex, 1);
        tabs.splice(toIndex, 0, moved);
        return { tabs };
      });
      void get().savePersistedTabs();
    },

    reopenClosedTab: () => {
      const { closedTabs, tabs, activeTabId } = get();
      if (closedTabs.length === 0) return;

      const [tabToReopen, ...remainingClosed] = closedTabs;
      const newTab: TabEntry = {
        ...tabToReopen,
        id: crypto.randomUUID(),
      };

      set({
        tabs: [...withActiveSnapshot(tabs, activeTabId), newTab],
        activeTabId: newTab.id,
        closedTabs: remainingClosed,
      });

      void get().savePersistedTabs();
    },

    setActiveTab: (tabId: string) => {
      const { tabs, activeTabId } = get();
      if (activeTabId === tabId) return;
      set({ tabs: withActiveSnapshot(tabs, activeTabId), activeTabId: tabId });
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
      set({ tabs: [gallery], activeTabId: gallery.id });
    },

    savePersistedTabs: async () => {
      try {
        const { useAppSettingsStore } = await import(
          "@/stores/use-app-settings-store"
        );
        if (!useAppSettingsStore.getState().persistTabs) return;
        const { tabs } = get();
        const descriptors: PersistedTabDescriptor[] = tabs.map(describeTab);
        const store = await load(TABS_STORE_NAME, {
          autoSave: true,
          defaults: {},
        });
        await store.set(PERSISTED_TABS_KEY, descriptors);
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
        if (!useAppSettingsStore.getState().persistTabs) return;

        const store = await load(TABS_STORE_NAME, {
          autoSave: false,
          defaults: {},
        });
        const raw = await store.get<unknown>(PERSISTED_TABS_KEY);
        if (!Array.isArray(raw) || raw.length === 0) return;

        const { useGalleryStore } = await import("@/stores/use-gallery-store");
        const { thumbnails } = useGalleryStore.getState();
        const { useRecordingsStore } = await import(
          "@/stores/use-recordings-store"
        );
        const recordings = useRecordingsStore.getState();

        const restored: TabEntry[] = restoreTabs(raw, {
          thumbnailName: (id) => thumbnails.find((t) => t.id === id)?.name,
          // Before the library has loaded every recording is kept: the
          // editor itself says so when one is gone.
          hasRecording: (projectId) =>
            !recordings.isLoaded || recordings.isActive(projectId),
          createId: () => crypto.randomUUID(),
        });

        if (restored.length > 0) {
          set({ tabs: restored, activeTabId: restored[0].id });
        }
      } catch (error) {
        logger.error({ err: error }, "[Tabs] Failed to restore tabs");
      }
    },
  };
});

/**
 * True when the active tab is a project tab, i.e. the image editor is the
 * visible tab. The editor stays mounted (display: none) behind page tabs, so
 * its window-level keyboard handlers must check this before acting (B11).
 */
export const isEditorTabActive = (): boolean => {
  const { tabs, activeTabId } = useTabsStore.getState();
  return tabs.find((t) => t.id === activeTabId)?.kind === "project";
};
