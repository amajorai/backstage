// The rows of the panel: layers from top to bottom, groups with their children.
import type { GroupLayer, Layer } from "@/stores/use-editor-store";

interface DisplayItem {
  layer: Layer;
  realIdx: number;
  isGroupHeader: boolean;
  children: Array<{ layer: Layer; realIdx: number }>;
}

export function buildDisplayItems(layers: Layer[]): DisplayItem[] {
  const childIdSet = new Set(layers.filter((l) => l.groupId).map((l) => l.id));
  const items: DisplayItem[] = [];

  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i];
    if (childIdSet.has(layer.id)) {
      continue;
    }

    if (layer.type === "group") {
      const group = layer as GroupLayer;
      const children: Array<{ layer: Layer; realIdx: number }> = [];
      let j = i + 1;
      while (j < layers.length && layers[j].groupId === group.id) {
        children.unshift({ layer: layers[j], realIdx: j });
        j++;
      }
      items.push({ layer, realIdx: i, isGroupHeader: true, children });
    } else {
      items.push({ layer, realIdx: i, isGroupHeader: false, children: [] });
    }
  }

  return items;
}
