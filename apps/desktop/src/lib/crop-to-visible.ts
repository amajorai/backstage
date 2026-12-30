// Smart Crop: cuts the see-through border off an image layer.
import { getLayerBitmapMapping } from "@/lib/image-layer-mapping";
import { loadImage } from "@/lib/load-image";
import type { ImageLayer } from "@/stores/use-editor-store";

interface Bounds {
  /** The last visible column and row. */
  maxX: number;
  maxY: number;
  minX: number;
  minY: number;
}

/** The part of the picture that is not fully see-through, if there is any. */
export function visibleBounds({
  data,
  height,
  width,
}: Pick<ImageData, "data" | "height" | "width">): Bounds | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 0) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = y;
      }
    }
  }
  return maxX < 0 ? null : { maxX, maxY, minX, minY };
}

function drawPart(
  img: HTMLImageElement,
  { maxX, maxY, minX, minY }: Bounds
): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = maxX - minX + 1;
  canvas.height = maxY - minY + 1;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("The image could not be read");
  }
  ctx.drawImage(img, -minX, -minY);
  return ctx;
}

/**
 * The layer's new picture and box. The bounds are bitmap pixels; the layer is
 * often shown smaller than its bitmap, so they are mapped back to layer units
 * (and through flip and rotation) to keep the visible pixels where they were
 * (B13).
 */
export async function cropToVisible(
  layer: ImageLayer
): Promise<Partial<ImageLayer> | "empty" | "no-border"> {
  const img = await loadImage(layer.dataUrl);
  const { height, width } = img;
  const whole = { maxX: width - 1, maxY: height - 1, minX: 0, minY: 0 };
  const bounds = visibleBounds(
    drawPart(img, whole).getImageData(0, 0, width, height)
  );
  if (!bounds) {
    return "empty";
  }
  const { maxX, maxY, minX, minY } = bounds;
  if (maxX - minX + 1 === width && maxY - minY + 1 === height) {
    return "no-border";
  }

  const map = getLayerBitmapMapping(layer, width, height);
  const left = (minX - map.originX) / map.kx;
  const right = (maxX + 1 - map.originX) / map.kx;
  const top = (minY - map.originY) / map.ky;
  const bottom = (maxY + 1 - map.originY) / map.ky;
  const dx = (layer.flipHorizontal ? layer.width - right : left) * layer.scaleX;
  const dy = (layer.flipVertical ? layer.height - bottom : top) * layer.scaleY;
  const rad = (layer.rotation * Math.PI) / 180;
  return {
    dataUrl: drawPart(img, bounds).canvas.toDataURL("image/png"),
    x: layer.x + dx * Math.cos(rad) - dy * Math.sin(rad),
    y: layer.y + dx * Math.sin(rad) + dy * Math.cos(rad),
    width: right - left,
    height: bottom - top,
  };
}
