import { buildParentMap, getAncestors } from "@/lib/layer-stack";
import type { Layer } from "@/stores/use-editor-store";

/**
 * The layers with the lock of their groups: all in a locked group, also in a
 * group inside it, is locked. For whatever moves, changes or deletes layers.
 */
export const withGroupLocks = (layers: readonly Layer[]): readonly Layer[] => {
  const lockedGroups = new Set(
    layers.filter((l) => l.type === "group" && l.locked).map((l) => l.id)
  );
  if (lockedGroups.size === 0) {
    return layers;
  }
  const parents = buildParentMap(layers);
  return layers.map((l) =>
    !l.locked && getAncestors(parents, l.id).some((id) => lockedGroups.has(id))
      ? { ...l, locked: true }
      : l
  );
};
