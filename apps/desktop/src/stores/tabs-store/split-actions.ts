// Tabs shown together: starting, changing and ending a split.
import {
  equalizeNode,
  reassignLeaves,
  setSizesAt,
  swapLeaves,
} from "@/lib/split-tree";
import {
  addToSplitIn,
  findSplit,
  removeFromSplitIn,
  splitPaneIn,
  updateSplitRoot,
} from "@/stores/tab-splits";
import type { TabsStoreContext } from "@/stores/tabs-store/shared";
import type { TabsState } from "@/stores/use-tabs-store";

type Actions = Pick<
  TabsState,
  | "splitPane"
  | "addTabToSplit"
  | "swapSplitPanes"
  | "reorderSplitTabs"
  | "removeFromSplit"
  | "unsplit"
  | "setSplitOrientation"
  | "setSplitSizes"
  | "equalizeSplit"
  | "toggleSplit"
>;

export const createSplitActions = ({
  commit,
  get,
  persist,
  set,
}: TabsStoreContext): Actions => ({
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
    if (!tabs.some((t) => t.id === tabId)) {
      return "unchanged";
    }
    const result = addToSplitIn(splits, splitId, tabId);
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
});
