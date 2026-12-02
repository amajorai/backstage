/**
 * "Remove from Group" (B47): the layer leaves its group one level up and
 * lands right above the group it left, so it stays where it was in the stack
 * (it used to jump to the very top of the page). A group header moves with
 * its whole span. See lib/layer-stack.ts for the stack model.
 */
import {
  buildParentMap,
  getSpanEnd,
  withGroupId,
} from "@/lib/layer-stack";
import type { Layer } from "@/stores/use-editor-store";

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
