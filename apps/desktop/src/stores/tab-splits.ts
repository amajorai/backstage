// Pure rules of split views in the tab strip: which tabs share the screen,
// how the strip keeps them together and how a split is written to disk.
// No store and no Tauri, so they are unit-tested
// (`__tests__/tab-splits.test.ts`).

import {
  containsLeaf,
  equalSizes,
  insertLeaf,
  leafOrder,
  makeBranch,
  makeLeaf,
  normalizeNode,
  parseSplitNode,
  pruneToMembers,
  removeLeaf,
  type SplitBranch,
  type SplitDirection,
  type SplitNode,
} from "@/lib/split-tree";
import type { TabEntry } from "@/stores/use-tabs-store";

/** Tabs shown together. A tab is in one split at most. */
export interface SplitGroup {
  id: string;
  root: SplitBranch;
}

/** A split as written to disk: leaves hold the tab's position in the strip. */
export interface PersistedSplit {
  root: SplitNode;
}

export const findSplit = (
  splits: readonly SplitGroup[],
  tabId: string | null | undefined
): SplitGroup | undefined =>
  tabId ? splits.find((split) => containsLeaf(split.root, tabId)) : undefined;

/** The tabs on screen: the active tab's split, or the active tab alone. */
export const visibleTabIds = (
  splits: readonly SplitGroup[],
  activeTabId: string | null
): string[] => {
  if (!activeTabId) {
    return [];
  }
  const split = findSplit(splits, activeTabId);
  return split ? leafOrder(split.root) : [activeTabId];
};

/**
 * Splits that still make sense for `tabs`: closed tabs leave their split, a
 * tab claimed twice stays in the first split only, and a split with fewer
 * than two tabs is no longer a split.
 */
export const reconcileSplits = (
  splits: readonly SplitGroup[],
  tabs: readonly TabEntry[]
): SplitGroup[] => {
  const free = new Set(tabs.map((tab) => tab.id));
  const kept: SplitGroup[] = [];
  for (const split of splits) {
    const root = pruneToMembers(split.root, free);
    if (!root || root.type !== "branch") {
      continue;
    }
    for (const tabId of leafOrder(root)) {
      free.delete(tabId);
    }
    kept.push(root === split.root ? split : { id: split.id, root });
  }
  return kept;
};

/**
 * The strip order: the tabs of a split sit next to each other, where the
 * first of them was, in the order their panes read on screen.
 */
export const orderTabs = (
  tabs: readonly TabEntry[],
  splits: readonly SplitGroup[]
): TabEntry[] => {
  if (splits.length === 0) {
    return [...tabs];
  }
  const byId = new Map(tabs.map((tab) => [tab.id, tab]));
  const placed = new Set<string>();
  const ordered: TabEntry[] = [];
  for (const tab of tabs) {
    if (placed.has(tab.id)) {
      continue;
    }
    const split = findSplit(splits, tab.id);
    const ids = split ? leafOrder(split.root) : [tab.id];
    for (const id of ids) {
      const member = byId.get(id);
      if (member && !placed.has(id)) {
        placed.add(id);
        ordered.push(member);
      }
    }
  }
  return ordered;
};

/**
 * The image editor is one instance, so a split can show one image at a time.
 * True when `tabIds` respect that.
 */
export const canShareSplit = (
  tabs: readonly TabEntry[],
  tabIds: readonly string[]
): boolean => {
  const members = new Set(tabIds);
  let images = 0;
  for (const tab of tabs) {
    if (members.has(tab.id) && tab.kind === "project") {
      images += 1;
    }
  }
  return images <= 1;
};

/**
 * The image tab whose work is loaded in the editor: the active tab when it
 * is an image, else the image shown in the active tab's split, else the one
 * loaded before (it stays loaded, out of sight).
 */
export const resolveEditorTabId = (
  tabs: readonly TabEntry[],
  splits: readonly SplitGroup[],
  activeTabId: string | null,
  previous: string | null
): string | null => {
  const isImage = (id: string | null): boolean =>
    tabs.some((tab) => tab.id === id && tab.kind === "project");
  if (isImage(activeTabId)) {
    return activeTabId;
  }
  const shown = visibleTabIds(splits, activeTabId).find(isImage);
  if (shown) {
    return shown;
  }
  return isImage(previous) ? previous : null;
};

export type SplitPaneOutcome = "ok" | "one-image" | "unchanged";

/**
 * Splits after `sourceTabId` was dropped on the `direction` side of
 * `targetTabId`: a new split when the target had none, a new pane when it
 * had one. The source leaves the split it was in.
 */
export const splitPaneIn = (
  splits: readonly SplitGroup[],
  tabs: readonly TabEntry[],
  sourceTabId: string,
  targetTabId: string,
  direction: SplitDirection,
  createId: () => string
): { outcome: SplitPaneOutcome; splits: SplitGroup[] } => {
  const unchanged = { outcome: "unchanged" as const, splits: [...splits] };
  const has = (id: string): boolean => tabs.some((tab) => tab.id === id);
  if (sourceTabId === targetTabId || !has(sourceTabId) || !has(targetTabId)) {
    return unchanged;
  }
  const targetSplit = findSplit(splits, targetTabId);
  const members = targetSplit ? leafOrder(targetSplit.root) : [targetTabId];
  if (!canShareSplit(tabs, [...members, sourceTabId])) {
    return { outcome: "one-image", splits: [...splits] };
  }
  // The source leaves wherever it was; its old split may end here.
  const without: SplitGroup[] = [];
  let base: SplitNode = makeLeaf(targetTabId);
  let id = createId();
  for (const split of splits) {
    const root = removeLeaf(split.root, sourceTabId);
    if (split === targetSplit) {
      id = split.id;
      base = root ?? base;
      continue;
    }
    if (root?.type === "branch") {
      without.push(root === split.root ? split : { id: split.id, root });
    }
  }
  const root = normalizeNode(
    insertLeaf(base, targetTabId, sourceTabId, direction)
  );
  if (!root || root.type !== "branch") {
    return unchanged;
  }
  return { outcome: "ok", splits: [...without, { id, root }] };
};

/** Splits after `tabId` joined `splitId` as its last pane. */
export const addToSplitIn = (
  splits: readonly SplitGroup[],
  tabs: readonly TabEntry[],
  splitId: string,
  tabId: string
): { outcome: SplitPaneOutcome; splits: SplitGroup[] } => {
  const target = splits.find((split) => split.id === splitId);
  if (!target || containsLeaf(target.root, tabId)) {
    return { outcome: "unchanged", splits: [...splits] };
  }
  if (!canShareSplit(tabs, [...leafOrder(target.root), tabId])) {
    return { outcome: "one-image", splits: [...splits] };
  }
  const next: SplitGroup[] = [];
  for (const split of splits) {
    if (split === target) {
      const count = split.root.children.length;
      const share = 1 / (count + 1);
      next.push({
        id: split.id,
        root: makeBranch(
          split.root.orientation,
          [...split.root.children, makeLeaf(tabId)],
          [...split.root.sizes.map((size) => size * (1 - share)), share]
        ),
      });
      continue;
    }
    const root = removeLeaf(split.root, tabId);
    if (root?.type === "branch") {
      next.push(root === split.root ? split : { id: split.id, root });
    }
  }
  return { outcome: "ok", splits: next };
};

/** Splits after `tabId` left its split. */
export const removeFromSplitIn = (
  splits: readonly SplitGroup[],
  tabId: string
): SplitGroup[] => {
  const next: SplitGroup[] = [];
  for (const split of splits) {
    const root = removeLeaf(split.root, tabId);
    if (root?.type === "branch") {
      next.push(root === split.root ? split : { id: split.id, root });
    }
  }
  return next;
};

/** Changes the root of one split; a result that is no branch ends the split. */
export const updateSplitRoot = (
  splits: readonly SplitGroup[],
  splitId: string,
  change: (root: SplitBranch) => SplitNode | null
): SplitGroup[] => {
  const next: SplitGroup[] = [];
  for (const split of splits) {
    if (split.id !== splitId) {
      next.push(split);
      continue;
    }
    const changed = change(split.root);
    const root = changed ? normalizeNode(changed) : null;
    if (root?.type === "branch") {
      next.push({ id: split.id, root });
    }
  }
  return next;
};

/** A two-pane split of even halves, side by side. */
export const makePairSplit = (
  id: string,
  firstTabId: string,
  secondTabId: string
): SplitGroup => ({
  id,
  root: makeBranch(
    "columns",
    [makeLeaf(firstTabId), makeLeaf(secondTabId)],
    equalSizes(2)
  ),
});

const mapLeaves = (
  node: SplitNode,
  rename: (tabId: string) => string | null
): SplitNode | null => {
  if (node.type === "leaf") {
    const next = rename(node.tabId);
    return next === null ? null : makeLeaf(next);
  }
  const children: SplitNode[] = [];
  const sizes: number[] = [];
  node.children.forEach((child, index) => {
    const mapped = mapLeaves(child, rename);
    if (mapped) {
      children.push(mapped);
      sizes.push(node.sizes[index] ?? 0);
    }
  });
  if (children.length === 0) {
    return null;
  }
  return normalizeNode({ ...node, children, sizes });
};

/** Splits for disk. Tab ids change on every start, so positions are kept. */
export const describeSplits = (
  tabs: readonly TabEntry[],
  splits: readonly SplitGroup[]
): PersistedSplit[] => {
  const position = new Map(tabs.map((tab, index) => [tab.id, String(index)]));
  const described: PersistedSplit[] = [];
  for (const split of splits) {
    const root = mapLeaves(split.root, (tabId) => position.get(tabId) ?? null);
    if (root?.type === "branch") {
      described.push({ root });
    }
  }
  return described;
};

/**
 * Splits from what `describeSplits` wrote. `slots` holds the restored tab of
 * each written position, or null where the tab is gone.
 */
export const restoreSplits = (
  raw: unknown,
  slots: readonly (TabEntry | null)[],
  createId: () => string
): SplitGroup[] => {
  if (!Array.isArray(raw)) {
    return [];
  }
  const tabs = slots.filter((tab): tab is TabEntry => tab !== null);
  const restored: SplitGroup[] = [];
  for (const item of raw) {
    const parsed =
      typeof item === "object" && item !== null && "root" in item
        ? parseSplitNode((item as { root: unknown }).root)
        : null;
    if (!parsed) {
      continue;
    }
    const root = mapLeaves(
      parsed,
      (position) => slots[Number(position)]?.id ?? null
    );
    if (root?.type === "branch" && canShareSplit(tabs, leafOrder(root))) {
      restored.push({ id: createId(), root });
    }
  }
  return reconcileSplits(restored, tabs);
};
