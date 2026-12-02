// The layout of a split view as a tree. Branches alternate between columns
// (side by side) and rows (stacked); leaves are tabs. `sizes` holds one
// fraction per child along the branch's main axis and sums to about 1.
//
// Every function is pure: it returns new nodes and never changes its input, so
// the tab store can call them inside state updates and tests cover them
// directly. Same model as Ryu's split tree, so the two apps behave alike.

/** How a branch divides its space: side by side or stacked. */
export type SplitOrientation = "columns" | "rows";

/** Where a dropped tab lands in relation to the pane it was dropped on. */
export type SplitDirection = "left" | "right" | "up" | "down";

export interface SplitLeaf {
  type: "leaf";
  tabId: string;
}

export interface SplitBranch {
  type: "branch";
  orientation: SplitOrientation;
  children: SplitNode[];
  /** One fraction per child along the main axis, summing to about 1. */
  sizes: number[];
}

export type SplitNode = SplitLeaf | SplitBranch;

/** The axis a drop direction divides. */
export const directionOrientation = (
  direction: SplitDirection
): SplitOrientation =>
  direction === "left" || direction === "right" ? "columns" : "rows";

/** True when the dropped pane lands before (left of or above) its target. */
export const directionBefore = (direction: SplitDirection): boolean =>
  direction === "left" || direction === "up";

/** Even fractions for `count` children. */
export const equalSizes = (count: number): number[] =>
  Array.from({ length: count }, () => 1 / count);

export const makeLeaf = (tabId: string): SplitLeaf => ({ type: "leaf", tabId });

export const makeBranch = (
  orientation: SplitOrientation,
  children: SplitNode[],
  sizes?: number[]
): SplitBranch => ({
  type: "branch",
  orientation,
  children,
  sizes:
    sizes && sizes.length === children.length
      ? sizes
      : equalSizes(children.length),
});

/** Tab ids of every leaf in reading order: left to right, top to bottom. */
export const leafOrder = (node: SplitNode): string[] =>
  node.type === "leaf" ? [node.tabId] : node.children.flatMap(leafOrder);

export const containsLeaf = (node: SplitNode, tabId: string): boolean =>
  node.type === "leaf"
    ? node.tabId === tabId
    : node.children.some((child) => containsLeaf(child, tabId));

/** Scales `sizes` to sum to 1; damaged input falls back to equal shares. */
const renormalizeSizes = (sizes: number[]): number[] => {
  const cleaned = sizes.map((size) =>
    Number.isFinite(size) && size > 0 ? size : 0
  );
  const sum = cleaned.reduce((total, size) => total + size, 0);
  if (sum <= 0) {
    return equalSizes(sizes.length);
  }
  return cleaned.map((size) => size / sum);
};

/**
 * Tidies a tree: a branch with one child becomes that child, a child branch
 * with its parent's orientation is folded into the parent, empty branches go.
 * Returns null when nothing is left. Every change below ends here, so the
 * tree never collects odd shapes.
 */
export const normalizeNode = (node: SplitNode): SplitNode | null => {
  if (node.type === "leaf") {
    return node;
  }
  const children: SplitNode[] = [];
  const sizes: number[] = [];
  node.children.forEach((child, index) => {
    const cleaned = normalizeNode(child);
    if (!cleaned) {
      return;
    }
    const fraction = node.sizes[index] ?? 0;
    if (cleaned.type === "branch" && cleaned.orientation === node.orientation) {
      cleaned.children.forEach((grandchild, inner) => {
        children.push(grandchild);
        sizes.push(fraction * (cleaned.sizes[inner] ?? 0));
      });
      return;
    }
    children.push(cleaned);
    sizes.push(fraction);
  });
  if (children.length === 0) {
    return null;
  }
  if (children.length === 1) {
    return children[0] ?? null;
  }
  return {
    type: "branch",
    orientation: node.orientation,
    children,
    sizes: renormalizeSizes(sizes),
  };
};

/** Keeps only the leaves that `keep` accepts, then tidies. */
const filterLeaves = (
  node: SplitNode,
  keep: (tabId: string) => boolean
): SplitNode | null => {
  const strip = (current: SplitNode): SplitNode | null => {
    if (current.type === "leaf") {
      return keep(current.tabId) ? current : null;
    }
    const children: SplitNode[] = [];
    const sizes: number[] = [];
    current.children.forEach((child, index) => {
      const kept = strip(child);
      if (kept) {
        children.push(kept);
        sizes.push(current.sizes[index] ?? 0);
      }
    });
    if (children.length === 0) {
      return null;
    }
    return { ...current, children, sizes: renormalizeSizes(sizes) };
  };
  const stripped = strip(node);
  return stripped ? normalizeNode(stripped) : null;
};

/** Drops every leaf whose tab is not in `keep`. */
export const pruneToMembers = (
  node: SplitNode,
  keep: ReadonlySet<string>
): SplitNode | null => filterLeaves(node, (tabId) => keep.has(tabId));

/** Removes the leaf of `tabId`. Null when the tree becomes empty. */
export const removeLeaf = (node: SplitNode, tabId: string): SplitNode | null =>
  filterLeaves(node, (id) => id !== tabId);

/**
 * Adds a leaf for `tabId` next to `targetTabId`. When the target's branch
 * already runs along the drop axis, the new pane becomes its sibling and takes
 * half of the target's share. Otherwise the target is replaced by a 50/50
 * pair across the other axis. Unchanged when the target is not in the tree.
 */
export const insertLeaf = (
  node: SplitNode,
  targetTabId: string,
  tabId: string,
  direction: SplitDirection
): SplitNode => {
  const axis = directionOrientation(direction);
  const before = directionBefore(direction);
  const pairFor = (target: SplitLeaf): SplitBranch =>
    makeBranch(
      axis,
      before ? [makeLeaf(tabId), target] : [target, makeLeaf(tabId)]
    );
  if (node.type === "leaf") {
    return node.tabId === targetTabId ? pairFor(node) : node;
  }
  const index = node.children.findIndex(
    (child) => child.type === "leaf" && child.tabId === targetTabId
  );
  if (index !== -1 && node.orientation === axis) {
    const children = [...node.children];
    const sizes = [...node.sizes];
    const half = (sizes[index] ?? 1 / node.children.length) / 2;
    sizes[index] = half;
    children.splice(before ? index : index + 1, 0, makeLeaf(tabId));
    sizes.splice(before ? index : index + 1, 0, half);
    return { ...node, children, sizes: renormalizeSizes(sizes) };
  }
  if (index !== -1) {
    const target = node.children[index];
    if (target?.type !== "leaf") {
      return node;
    }
    const children = [...node.children];
    children[index] = pairFor(target);
    return { ...node, children };
  }
  return {
    ...node,
    children: node.children.map((child) =>
      containsLeaf(child, targetTabId)
        ? insertLeaf(child, targetTabId, tabId, direction)
        : child
    ),
  };
};

/** Two panes trade places; the shape and every size stay as they are. */
export const swapLeaves = (
  node: SplitNode,
  first: string,
  second: string
): SplitNode => {
  if (node.type === "leaf") {
    if (node.tabId === first) {
      return makeLeaf(second);
    }
    if (node.tabId === second) {
      return makeLeaf(first);
    }
    return node;
  }
  return {
    ...node,
    children: node.children.map((child) => swapLeaves(child, first, second)),
  };
};

/**
 * Puts the same tabs into the same panes in a new reading order. The shape
 * and sizes stay; only who sits where changes. Unchanged when `order` is not
 * a reordering of the tree's own tabs.
 */
export const reassignLeaves = (
  node: SplitNode,
  order: readonly string[]
): SplitNode => {
  const current = leafOrder(node);
  const same =
    current.length === order.length &&
    new Set(order).size === order.length &&
    order.every((tabId) => current.includes(tabId));
  if (!same) {
    return node;
  }
  let next = 0;
  const walk = (inner: SplitNode): SplitNode => {
    if (inner.type === "leaf") {
      const tabId = order[next] ?? inner.tabId;
      next += 1;
      return makeLeaf(tabId);
    }
    return { ...inner, children: inner.children.map(walk) };
  };
  return walk(node);
};

/**
 * Replaces the sizes of the branch at `path` (child indexes from the root;
 * an empty path is the root). A wrong count is ignored.
 */
export const setSizesAt = (
  node: SplitNode,
  path: readonly number[],
  sizes: number[]
): SplitNode => {
  if (node.type === "leaf") {
    return node;
  }
  if (path.length === 0) {
    return sizes.length === node.children.length
      ? { ...node, sizes: renormalizeSizes(sizes) }
      : node;
  }
  const [head, ...rest] = path;
  const child = head === undefined ? undefined : node.children[head];
  if (!child || head === undefined) {
    return node;
  }
  const children = [...node.children];
  children[head] = setSizesAt(child, rest, sizes);
  return { ...node, children };
};

/** Gives every branch equal shares, at every depth. */
export const equalizeNode = (node: SplitNode): SplitNode =>
  node.type === "leaf"
    ? node
    : {
        ...node,
        children: node.children.map(equalizeNode),
        sizes: equalSizes(node.children.length),
      };

/** True when `equalizeNode` would change nothing a person could see. */
export const isEqualized = (node: SplitNode): boolean => {
  if (node.type === "leaf") {
    return true;
  }
  const even = 1 / node.children.length;
  return (
    node.sizes.length === node.children.length &&
    node.sizes.every((size) => Math.abs(size - even) < 0.005) &&
    node.children.every(isEqualized)
  );
};

/** The orientation of the branch that directly holds the leaf of `tabId`. */
export const parentOrientation = (
  node: SplitNode,
  tabId: string
): SplitOrientation | null => {
  if (node.type === "leaf") {
    return null;
  }
  for (const child of node.children) {
    if (child.type === "leaf" && child.tabId === tabId) {
      return node.orientation;
    }
    const inner = parentOrientation(child, tabId);
    if (inner) {
      return inner;
    }
  }
  return null;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** Reads a tree written to disk. Null when it is damaged. */
export const parseSplitNode = (raw: unknown): SplitNode | null => {
  if (!isRecord(raw)) {
    return null;
  }
  if (raw.type === "leaf") {
    return typeof raw.tabId === "string" && raw.tabId.length > 0
      ? makeLeaf(raw.tabId)
      : null;
  }
  if (raw.type !== "branch" || !Array.isArray(raw.children)) {
    return null;
  }
  const orientation: SplitOrientation =
    raw.orientation === "rows" ? "rows" : "columns";
  const children: SplitNode[] = [];
  const sizes: number[] = [];
  const rawSizes = Array.isArray(raw.sizes) ? raw.sizes : [];
  raw.children.forEach((child, index) => {
    const parsed = parseSplitNode(child);
    if (parsed) {
      children.push(parsed);
      const size = rawSizes[index];
      sizes.push(typeof size === "number" ? size : 0);
    }
  });
  if (children.length === 0) {
    return null;
  }
  return normalizeNode({
    type: "branch",
    orientation,
    children,
    sizes: renormalizeSizes(sizes),
  });
};
