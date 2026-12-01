/**
 * "Set as Background" (B1): pure planning of the new stack.
 *
 * Every page starts with a locked white rect named "Background" at the bottom
 * of the stack. The layer that becomes the background goes right above that
 * rect (it used to go under it and vanish), leaves any group, loses its
 * rotation and covers the page:
 * - image, animated image and SVG keep their shown aspect ratio and are scaled
 *   to cover the page, centred (the overflow is cut by the page edge),
 * - a rect shape is stretched over the page, a centred shape (ellipse,
 *   polygon, star) is centred on the page at page size,
 * - text and paint layers only move to the page origin.
 */
import { isFullCanvasRect } from "@/lib/agent-tools/layer-info";
import type { Layer } from "@/stores/use-editor-store";

export interface PageSize {
  width: number;
  height: number;
}

/** Locked full-page rects at the bottom of the stack: the page's own base. */
const isLockedPageBase = (layer: Layer, page: PageSize): boolean =>
  layer.locked && isFullCanvasRect(layer, page.width, page.height);

/** Index (in `layers`) where the new background goes: above the page base. */
export const backgroundInsertIndex = (
  layers: readonly Layer[],
  page: PageSize
): number => {
  let index = 0;
  while (index < layers.length && isLockedPageBase(layers[index], page)) {
    index++;
  }
  return index;
};

/** Smallest uniform scale of (w, h) that covers the page, and the result. */
export const coverFit = (
  width: number,
  height: number,
  page: PageSize
): { x: number; y: number; width: number; height: number } => {
  if (!(width > 0 && height > 0)) {
    return { x: 0, y: 0, width: page.width, height: page.height };
  }
  const scale = Math.max(page.width / width, page.height / height);
  const w = width * scale;
  const h = height * scale;
  return { x: (page.width - w) / 2, y: (page.height - h) / 2, width: w, height: h };
};

/** The layer as a page background (position and size only). */
export const asBackgroundLayer = (layer: Layer, page: PageSize): Layer => {
  const { groupId: _group, ...rest } = layer;
  const reset = { ...rest, rotation: 0, scaleX: 1, scaleY: 1 };
  switch (layer.type) {
    case "image":
    case "animated-image":
    case "svg": {
      const box = coverFit(
        layer.width * Math.abs(layer.scaleX ?? 1),
        layer.height * Math.abs(layer.scaleY ?? 1),
        page
      );
      return { ...reset, ...box } as Layer;
    }
    case "shape":
      return (
        layer.shapeType === "rect"
          ? { ...reset, x: 0, y: 0, width: page.width, height: page.height }
          : {
              ...reset,
              x: page.width / 2,
              y: page.height / 2,
              width: page.width,
              height: page.height,
            }
      ) as Layer;
    default:
      return { ...reset, x: 0, y: 0 } as Layer;
  }
};

/**
 * The stack after making `id` the page background, or null when there is
 * nothing to do (unknown id, or a group header, which draws nothing).
 */
export const planSetAsBackground = (
  layers: readonly Layer[],
  id: string,
  page: PageSize
): Layer[] | null => {
  const layer = layers.find((l) => l.id === id);
  if (!layer || layer.type === "group") {
    return null;
  }
  const rest = layers.filter((l) => l.id !== id);
  const at = backgroundInsertIndex(rest, page);
  return [...rest.slice(0, at), asBackgroundLayer(layer, page), ...rest.slice(at)];
};
