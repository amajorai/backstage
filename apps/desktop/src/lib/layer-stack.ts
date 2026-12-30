/**
 * Layer stack and group tree (P2): pure functions over the flat layer array.
 *
 * Model (unchanged, nothing new is persisted): layers are one array in stack
 * order (index 0 is the bottom). A group is a header layer (type "group") that
 * draws nothing; its children carry groupId = header id and follow the header
 * as one contiguous run. Groups may nest. A "span" is a header plus all its
 * contiguous descendants; a "unit" is a span or a single ungrouped layer.
 * A groupId that points to no header on the page is treated as top level.
 *
 * The store actions (reorder, copy, paste, duplicate) and the canvas (group
 * selection, enter group) all go through this module so groups stay whole.
 */
import type { Layer } from "@/stores/use-editor-store";

/** Parent group id of each layer; undefined for top level (or orphan). */
export type ParentMap = ReadonlyMap<string, string | undefined>;

export const buildParentMap = (layers: readonly Layer[]): ParentMap => {
  const headers = new Set(
    layers.filter((l) => l.type === "group").map((l) => l.id)
  );
  const parents = new Map<string, string | undefined>();
  for (const l of layers) {
    parents.set(
      l.id,
      l.groupId && headers.has(l.groupId) && l.groupId !== l.id
        ? l.groupId
        : undefined
    );
  }
  return parents;
};

/** Ancestors of a layer, nearest first. Cycles are cut. */
export const getAncestors = (parents: ParentMap, id: string): string[] => {
  const chain: string[] = [];
  const seen = new Set<string>([id]);
  let parent = parents.get(id);
  while (parent && !seen.has(parent)) {
    chain.push(parent);
    seen.add(parent);
    parent = parents.get(parent);
  }
  return chain;
};

export const isDescendantOf = (
  parents: ParentMap,
  id: string,
  ancestorId: string
): boolean => getAncestors(parents, id).includes(ancestorId);

/** End (exclusive) of the unit that starts at `index`. */
export const getSpanEnd = (
  layers: readonly Layer[],
  index: number,
  parents: ParentMap = buildParentMap(layers)
): number => {
  const head = layers[index];
  if (!head) {
    return index;
  }
  let end = index + 1;
  if (head.type !== "group") {
    return end;
  }
  while (
    end < layers.length &&
    isDescendantOf(parents, layers[end].id, head.id)
  ) {
    end++;
  }
  return end;
};

interface Unit {
  start: number;
  end: number;
}

const unitOf = (
  layers: readonly Layer[],
  id: string,
  parents: ParentMap
): Unit | null => {
  const start = layers.findIndex((l) => l.id === id);
  if (start === -1) {
    return null;
  }
  return { start, end: getSpanEnd(layers, start, parents) };
};

/** Range [start, end) of the members of a parent (top level: whole array). */
const memberRange = (
  layers: readonly Layer[],
  parentId: string | undefined,
  parents: ParentMap
): Unit => {
  if (!parentId) {
    return { start: 0, end: layers.length };
  }
  const header = layers.findIndex((l) => l.id === parentId);
  return { start: header + 1, end: getSpanEnd(layers, header, parents) };
};

/** Start index of the sibling unit that contains `index` (same parent). */
export const siblingUnitStart = (
  layers: readonly Layer[],
  index: number,
  parentId: string | undefined,
  parents: ParentMap
): number => {
  let id = layers[index].id;
  // Climb from the layer to the ancestor that is a direct member of parentId
  while (parents.get(id) !== parentId) {
    const up = parents.get(id);
    if (!up) {
      break;
    }
    id = up;
  }
  return layers.findIndex((l) => l.id === id);
};

const moveRange = (
  layers: readonly Layer[],
  unit: Unit,
  insertAt: number
): Layer[] => {
  const span = layers.slice(unit.start, unit.end);
  const without = [...layers.slice(0, unit.start), ...layers.slice(unit.end)];
  without.splice(insertAt, 0, ...span);
  return without;
};

const sameOrder = (a: readonly Layer[], b: readonly Layer[]): boolean =>
  a.length === b.length && a.every((l, i) => l.id === b[i].id);

/**
 * One step forward ("up", towards the top) or backward among the layer's
 * siblings; a group moves with all its children and a layer never leaves its
 * group. Null when there is nothing to do (already first or last).
 */
export const moveUnitStep = (
  layers: readonly Layer[],
  id: string,
  direction: "up" | "down"
): Layer[] | null => {
  const parents = buildParentMap(layers);
  const unit = unitOf(layers, id, parents);
  if (!unit) {
    return null;
  }
  const parentId = parents.get(id);
  const range = memberRange(layers, parentId, parents);
  if (direction === "up") {
    if (unit.end >= range.end) {
      return null;
    }
    const next = {
      start: unit.end,
      end: getSpanEnd(layers, unit.end, parents),
    };
    // Put the next sibling unit in front of ours
    return moveRange(layers, next, unit.start);
  }
  if (unit.start <= range.start) {
    return null;
  }
  const prevStart = siblingUnitStart(layers, unit.start - 1, parentId, parents);
  if (prevStart < range.start) {
    return null;
  }
  return moveRange(layers, unit, prevStart);
};

/** Bring to front / send to back inside the layer's own group (or the page). */
export const moveUnitToEdge = (
  layers: readonly Layer[],
  id: string,
  edge: "front" | "back"
): Layer[] | null => {
  const parents = buildParentMap(layers);
  const unit = unitOf(layers, id, parents);
  if (!unit) {
    return null;
  }
  const range = memberRange(layers, parents.get(id), parents);
  const size = unit.end - unit.start;
  const insertAt = edge === "front" ? range.end - size : range.start;
  const result = moveRange(layers, unit, insertAt);
  return sameOrder(result, layers) ? null : result;
};

/**
 * Deepest group whose members surround the slot `p` of `layers` (the slot
 * before index p). The slot right after a span's last member is outside it,
 * unless `preferId` (the moved layer's old group) ends exactly there.
 */
const parentAtSlot = (
  layers: readonly Layer[],
  p: number,
  preferId: string | undefined
): string | undefined => {
  const parents = buildParentMap(layers);
  let best: { id: string; depth: number } | undefined;
  for (let h = 0; h < p; h++) {
    const header = layers[h];
    if (header.type !== "group") {
      continue;
    }
    const end = getSpanEnd(layers, h, parents);
    const inside = p < end || (header.id === preferId && p === end);
    if (inside) {
      const depth = getAncestors(parents, header.id).length;
      if (!best || depth >= best.depth) {
        best = { id: header.id, depth };
      }
    }
  }
  return best?.id;
};

export const withGroupId = (
  layer: Layer,
  groupId: string | undefined
): Layer => {
  if (groupId) {
    return layer.groupId === groupId ? layer : ({ ...layer, groupId } as Layer);
  }
  if (layer.groupId === undefined) {
    return layer;
  }
  const { groupId: _old, ...rest } = layer;
  return rest as Layer;
};

/**
 * Reorder like Array splice(from, 1) then splice(to, 0, item), but a group
 * moves with its whole span, and the moved unit joins or leaves groups by
 * where it lands: its groupId becomes the group around the drop slot (B9).
 * `parentId` forces the new parent instead (null: page level), for callers
 * that know it, like a drop above or below a group row in the Layers panel.
 */
export const reorderStack = (
  layers: readonly Layer[],
  fromIndex: number,
  toIndex: number,
  parentId?: string | null
): Layer[] | null => {
  const moving = layers[fromIndex];
  if (!moving) {
    return null;
  }
  const parents = buildParentMap(layers);
  const unit = {
    start: fromIndex,
    end: getSpanEnd(layers, fromIndex, parents),
  };
  const size = unit.end - unit.start;
  const withoutLength = layers.length - size;
  const insertAt =
    toIndex > fromIndex
      ? Math.max(0, Math.min(withoutLength, toIndex - size + 1))
      : Math.max(0, Math.min(withoutLength, toIndex));
  const without = [...layers.slice(0, unit.start), ...layers.slice(unit.end)];
  const newParent =
    parentId === undefined
      ? parentAtSlot(without, insertAt, parents.get(moving.id))
      : (parentId ?? undefined);
  const span = layers.slice(unit.start, unit.end);
  span[0] = withGroupId(span[0], newParent);
  without.splice(insertAt, 0, ...span);
  const unchanged = sameOrder(without, layers) && span[0] === layers[fromIndex];
  return unchanged ? null : without;
};

/** Selected layers without those inside another selected group. */
export const topLevelSelection = (
  layers: readonly Layer[],
  selectedIds: readonly string[]
): Layer[] => {
  const parents = buildParentMap(layers);
  const selected = new Set(selectedIds);
  return layers.filter(
    (l) =>
      selected.has(l.id) &&
      !getAncestors(parents, l.id).some((a) => selected.has(a))
  );
};

/**
 * Layers to put on the clipboard: every selected unlocked layer and, for a
 * selected group, its whole span (B7). Stack order is kept, so pasted spans
 * stay contiguous.
 */
export const collectCopyLayers = (
  layers: readonly Layer[],
  selectedIds: readonly string[]
): Layer[] => {
  const parents = buildParentMap(layers);
  const roots = new Set(
    topLevelSelection(layers, selectedIds)
      .filter((l) => !l.locked)
      .map((l) => l.id)
  );
  return layers.filter(
    (l) =>
      roots.has(l.id) || getAncestors(parents, l.id).some((a) => roots.has(a))
  );
};

/**
 * Fresh copies of clipboard layers: new ids, offset positions, children point
 * to their copied header, and a groupId whose header was not copied is
 * dropped, so a pasted child does not claim the original group (B7).
 * `rootIds` are the ids to select (layers not inside a copied group).
 */
export const cloneLayersWithNewIds = (
  source: readonly Layer[],
  offset: number,
  newId: () => string
): { layers: Layer[]; rootIds: string[] } => {
  const idMap = new Map<string, string>();
  for (const l of source) {
    idMap.set(l.id, newId());
  }
  const cloned = structuredClone(source).map((l) => {
    // Group headers draw nothing: their x/y stay as they were
    const shift = l.type === "group" ? 0 : offset;
    const copy = {
      ...l,
      id: idMap.get(l.id) ?? newId(),
      x: l.x + shift,
      y: l.y + shift,
    } as Layer;
    const mapped = l.groupId ? idMap.get(l.groupId) : undefined;
    return withGroupId(copy, mapped);
  });
  const rootIds = cloned
    .filter((l) => l.groupId === undefined)
    .map((l) => l.id);
  return { layers: cloned, rootIds };
};

/**
 * A layer with everything in it, each header right before its members. Follows
 * the group of each layer and not only its place: in a project saved by an
 * older version a member can lie apart from its group.
 */
const wholeUnit = (
  layers: readonly Layer[],
  root: Layer,
  parents: ParentMap,
  seen: Set<string> = new Set()
): Layer[] => {
  seen.add(root.id);
  return [
    root,
    ...layers
      .filter((l) => parents.get(l.id) === root.id && !seen.has(l.id))
      .flatMap((l) => wholeUnit(layers, l, parents, seen)),
  ];
};

/**
 * Duplicate every selected unit (a group with all its members) right above its
 * source, offset by `offset`, inside the same parent group. One result for the
 * whole selection, so the store pushes one undo step (B5, B6).
 */
export const duplicateUnits = (
  layers: readonly Layer[],
  selectedIds: readonly string[],
  offset: number,
  newId: () => string
): { layers: Layer[]; newIds: string[] } | null => {
  const roots = topLevelSelection(layers, selectedIds);
  if (roots.length === 0) {
    return null;
  }
  let result = [...layers];
  const newIds: string[] = [];
  for (const root of roots) {
    const parents = buildParentMap(result);
    const unit = unitOf(result, root.id, parents);
    if (!unit) {
      continue;
    }
    const { layers: copies } = cloneLayersWithNewIds(
      wholeUnit(result, root, parents),
      offset,
      newId
    );
    // The copied root keeps the source's parent group
    copies[0] = withGroupId(copies[0], parents.get(root.id));
    result = [
      ...result.slice(0, unit.end),
      ...copies,
      ...result.slice(unit.end),
    ];
    newIds.push(copies[0].id);
  }
  return { layers: result, newIds };
};

// ── Canvas selection (groups select as one, double click enters) ──────────────

/**
 * The group the current selection lives in: the common parent of every
 * selected layer, or undefined (page level). Clicks resolve inside it.
 */
export const selectionScope = (
  layers: readonly Layer[],
  selectedIds: readonly string[]
): string | undefined => {
  if (selectedIds.length === 0) {
    return undefined;
  }
  const parents = buildParentMap(layers);
  const first = parents.get(selectedIds[0]);
  return selectedIds.every((id) => parents.get(id) === first)
    ? first
    : undefined;
};

/**
 * What a click on layer `id` selects: the outermost group around it below
 * `scope` (or the layer itself). When `scope` is not one of its ancestors the
 * click leaves the group and selects at page level.
 */
export const resolveClickTarget = (
  layers: readonly Layer[],
  id: string,
  scope: string | undefined
): string => {
  const ancestors = getAncestors(buildParentMap(layers), id);
  const scopeIndex = scope ? ancestors.indexOf(scope) : -1;
  const below = scopeIndex === -1 ? ancestors : ancestors.slice(0, scopeIndex);
  return below.at(-1) ?? id;
};

/**
 * Layer ids whose canvas nodes act for the selection: a group header is
 * replaced by its visible, unlocked, non-group descendants (headers draw
 * nothing), skipping children of hidden groups. A locked group gives none.
 */
export const expandSelectionToNodeIds = (
  layers: readonly Layer[],
  selectedIds: readonly string[]
): string[] => {
  const parents = buildParentMap(layers);
  const byId = new Map(layers.map((l) => [l.id, l]));
  const out = new Set<string>();
  for (const root of topLevelSelection(layers, selectedIds)) {
    if (root.type !== "group") {
      out.add(root.id);
      continue;
    }
    if (root.locked) {
      continue;
    }
    for (const l of layers) {
      if (l.type === "group" || !l.visible || l.locked) {
        continue;
      }
      const ancestors = getAncestors(parents, l.id);
      const index = ancestors.indexOf(root.id);
      if (index === -1) {
        continue;
      }
      // Every group between the layer and the root must be visible and unlocked
      const blocked = ancestors.slice(0, index).some((a) => {
        const g = byId.get(a);
        return !g?.visible || g.locked;
      });
      if (!(blocked || !root.visible)) {
        out.add(l.id);
      }
    }
  }
  return [...out];
};

/** True when the selection holds at least one group header. */
export const selectionHasGroup = (
  layers: readonly Layer[],
  selectedIds: readonly string[]
): boolean => {
  const selected = new Set(selectedIds);
  return layers.some((l) => l.type === "group" && selected.has(l.id));
};
