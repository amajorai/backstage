// One tab drag, shared by the tab strip (which starts and ends it) and the
// workspace (which shows where the tab would land). Pointer events, not HTML
// drag and drop: the same code runs in the app window and in a browser, and
// the tab can follow the pointer.

import { create } from "zustand";
import {
  computeSplitLayout,
  type DropZone,
  FULL_PANE_RECT,
  type PaneRect,
  type PixelRect,
  paneRectPixels,
  zoneAtPoint,
  zonePreview,
} from "@/lib/split-layout";
import { canShareSplit, findSplit, visibleTabIds } from "@/stores/tab-splits";
import { useTabsStore } from "@/stores/use-tabs-store";

interface TabDragState {
  /** The tab being dragged, or null. */
  draggingId: string | null;
  /** True once the pointer left the strip for the workspace. */
  overWorkspace: boolean;
  /** Pointer position in the window. */
  x: number;
  y: number;
  begin: (tabId: string, x: number, y: number) => void;
  move: (x: number, y: number, overWorkspace: boolean) => void;
  end: () => void;
}

export const useTabDragStore = create<TabDragState>()((set) => ({
  draggingId: null,
  overWorkspace: false,
  x: 0,
  y: 0,
  begin: (tabId, x, y) =>
    set({ draggingId: tabId, overWorkspace: false, x, y }),
  move: (x, y, overWorkspace) => set({ x, y, overWorkspace }),
  end: () => set({ draggingId: null, overWorkspace: false }),
}));

/** The element the panes are laid out in. Set by the workspace. */
export const workspaceElement: { current: HTMLElement | null } = {
  current: null,
};

export interface PaneDropTarget {
  /** The pane under the pointer. */
  tabId: string;
  zone: DropZone;
  /** False when the drop would put two images into one split. */
  allowed: boolean;
  /** Where the dropped tab would sit, in workspace pixels. */
  preview: PixelRect;
}

/** The place of every tab on screen right now. */
export const currentPaneRects = (): Map<string, PaneRect> => {
  const { splits, activeTabId } = useTabsStore.getState();
  const split = findSplit(splits, activeTabId);
  if (split) {
    return computeSplitLayout(split.root).panes;
  }
  return new Map(activeTabId ? [[activeTabId, FULL_PANE_RECT]] : []);
};

/**
 * What a drop of `draggingId` at this window position would do, or null when
 * the pointer is outside the workspace or over the tab's own pane.
 */
export const paneDropTargetAt = (
  draggingId: string,
  clientX: number,
  clientY: number
): PaneDropTarget | null => {
  const element = workspaceElement.current;
  if (!element) {
    return null;
  }
  const box = element.getBoundingClientRect();
  const x = clientX - box.left;
  const y = clientY - box.top;
  if (x < 0 || y < 0 || x > box.width || y > box.height) {
    return null;
  }
  const { tabs, splits, activeTabId } = useTabsStore.getState();
  const visible = visibleTabIds(splits, activeTabId);
  for (const [tabId, rect] of currentPaneRects()) {
    const pane = paneRectPixels(rect, box);
    const inside =
      x >= pane.left &&
      x <= pane.left + pane.width &&
      y >= pane.top &&
      y <= pane.top + pane.height;
    if (!inside) {
      continue;
    }
    if (tabId === draggingId) {
      return null;
    }
    // Two panes of the same split can trade places.
    const zone = zoneAtPoint(x, y, pane, visible.includes(draggingId));
    return {
      tabId,
      zone,
      allowed:
        zone === "center" || canShareSplit(tabs, [...visible, draggingId]),
      preview: zonePreview(pane, zone),
    };
  }
  return null;
};

/** Carries out a drop. Returns false when it was not allowed. */
export const dropOnPane = (
  draggingId: string,
  target: PaneDropTarget
): boolean => {
  const store = useTabsStore.getState();
  if (target.zone === "center") {
    store.swapSplitPanes(draggingId, target.tabId);
    return true;
  }
  return store.splitPane(draggingId, target.tabId, target.zone) === "ok";
};
