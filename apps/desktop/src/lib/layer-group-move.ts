/**
 * Moves in and out of groups that keep every group whole.
 *
 * "Remove from Group" (B47): the layer leaves its group one level up and
 * lands right above the group it left, so it stays where it was in the stack
 * (it used to jump to the very top of the page). A group header moves with
 * its whole span. See lib/layer-stack.ts for the stack model.
 */
import {
  buildParentMap,
  getAncestors,
  getSpanEnd,
  isDescendantOf,
  siblingUnitStart,
  topLevelSelection,
  withGroupId,
} from "@/lib/layer-stack";
import type { GroupLayer, Layer } from "@/stores/use-editor-store";

/** The stack after `id` leaves its group, or null when it is in none. */
export const planRemoveFromGroup = (
  layers: readonly Layer[],
  id: string
): Layer[] | null => {
  const parents = buildParentMap(layers);
  const parentId = parents.get(id);
  const start = layers.findIndex((l) => l.id === id);
  if (start === -1 || !parentId) {
    return null;
  }
  const end = getSpanEnd(layers, start, parents);
  const unit = layers.slice(start, end);
  const without = [...layers.slice(0, start), ...layers.slice(end)];
  const header = without.findIndex((l) => l.id === parentId);
  const insertAt = getSpanEnd(without, header);
  // One level up: the old group's own parent (page level for a top group)
  unit[0] = withGroupId(unit[0], parents.get(parentId));
  without.splice(insertAt, 0, ...unit);
  return without;
};

/**
 * The stack after "Group Layers": the chosen layers, each group with all its
 * children, inside `group`. The new group goes in the deepest group that
 * holds all of them, where the topmost one was. Null when none is chosen.
 */
export const planGroup = (
  layers: readonly Layer[],
  chosenIds: readonly string[],
  group: GroupLayer
): Layer[] | null => {
  const parents = buildParentMap(layers);
  const roots = new Set(topLevelSelection(layers, chosenIds).map((l) => l.id));
  const isMoved = ({ id }: Layer) =>
    roots.has(id) || getAncestors(parents, id).some((a) => roots.has(a));
  const topIndex = layers.map(isMoved).lastIndexOf(true);
  if (topIndex === -1) {
    return null;
  }
  const parentId = getAncestors(parents, layers[topIndex].id).find((a) =>
    [...roots].every((id) => isDescendantOf(parents, id, a))
  );
  // Never between the children of another group that one of them leaves
  const sibling = siblingUnitStart(layers, topIndex, parentId, parents);
  const end = Math.max(topIndex + 1, getSpanEnd(layers, sibling, parents));
  const isLeft = (l: Layer) => !isMoved(l);
  return [
    ...layers.slice(0, end).filter(isLeft),
    withGroupId(group, parentId),
    ...layers
      .filter(isMoved)
      .map((l) => (roots.has(l.id) ? withGroupId(l, group.id) : l)),
    ...layers.slice(end),
  ];
};
