// The rows of the panel: layers from top to bottom, groups with their children.
import { buildParentMap } from "@/lib/layer-stack";
import type { Layer } from "@/stores/use-editor-store";

interface ChildItem {
  /** How many groups the row is in. */
  depth: number;
  layer: Layer;
  realIdx: number;
}

interface DisplayItem {
  layer: Layer;
  realIdx: number;
  isGroupHeader: boolean;
  /** Also the rows of the open groups inside this one. */
  children: ChildItem[];
}

/**
 * Follows the group of each layer and not only its place in the stack, so
 * every layer on the page has a row: also one in a group inside a group, one
 * that lies apart from its group, and one whose group is gone.
 */
export function buildDisplayItems(layers: Layer[]): DisplayItem[] {
  const parents = buildParentMap(layers);
  const members = new Map<string | undefined, number[]>();
  for (let i = layers.length - 1; i >= 0; i--) {
    const parentId = parents.get(layers[i].id);
    const rows = members.get(parentId);
    if (rows) {
      rows.push(i);
    } else {
      members.set(parentId, [i]);
    }
  }

  const childrenOf = (groupId: string, depth: number): ChildItem[] =>
    (members.get(groupId) ?? []).flatMap((realIdx) => {
      const layer = layers[realIdx];
      const isOpen = layer.type === "group" && !layer.collapsed;
      return [
        { depth, layer, realIdx },
        ...(isOpen ? childrenOf(layer.id, depth + 1) : []),
      ];
    });

  return (members.get(undefined) ?? []).map((realIdx) => {
    const layer = layers[realIdx];
    const isGroupHeader = layer.type === "group";
    return {
      layer,
      realIdx,
      isGroupHeader,
      children: isGroupHeader ? childrenOf(layer.id, 1) : [],
    };
  });
}
