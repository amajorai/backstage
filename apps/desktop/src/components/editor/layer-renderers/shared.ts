// What every layer renderer takes, and the filters they share.
import type Konva from "konva";
import {
  createAdjustmentFilter,
  hasAdjustments,
} from "@/lib/image-adjustments";
import type {
  Layer as EditorLayer,
  LayerAdjustments,
} from "@/stores/use-editor-store";

export interface LayerRenderProps {
  layer: EditorLayer;
  activeTool: string;
  isActive: boolean;
  imageCache: React.MutableRefObject<Map<string, HTMLImageElement>>;
  onDragStart: (e: Konva.KonvaEventObject<DragEvent>) => void;
  onDragMove: (e: Konva.KonvaEventObject<DragEvent>) => void;
  onDragEnd: (e: Konva.KonvaEventObject<DragEvent>, layerId: string) => void;
  onTransformStart: () => void;
  onTransform?: (e: Konva.KonvaEventObject<Event>) => void;
  onTransformEnd: (
    e: Konva.KonvaEventObject<Event>,
    layer: EditorLayer
  ) => void;
  onSelect: (layerId: string) => void;
  onDblClick?: (layerId: string) => void;
}

// Same pixel pipeline as the exporter (lib/image-adjustments.ts), so a
// filtered animated or draw layer exports as it looks (B35). Image layers are
// composited instead (lib/image-layer-composite.ts).
export function applyKonvaFilters(
  node: Konva.Image,
  adj: LayerAdjustments | undefined
) {
  if (!(adj && hasAdjustments(adj))) {
    node.filters([]);
    node.clearCache();
    return;
  }
  // Cache at an explicit ratio and tell the filter, so blur and sharpen radii
  // stay in layer units on any screen
  const pixelRatio = window.devicePixelRatio || 1;
  node.filters([createAdjustmentFilter(adj, pixelRatio)]);
  node.cache({ pixelRatio });
}

export const createDomCanvas = (
  width: number,
  height: number
): HTMLCanvasElement => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
};
