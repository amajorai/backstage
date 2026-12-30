// Crops an image layer: which pixels of its picture stay, and where the layer
// goes so that the kept part does not move on the canvas.
import type { Box } from "@/lib/canvas-snap";
import type { Size } from "@/lib/export-options";
import { getLayerBitmapMapping } from "@/lib/image-layer-mapping";
import type { ImageLayer } from "@/stores/use-editor-store";

interface Range {
  end: number;
  start: number;
}

const isEmpty = ({ end, start }: Range): boolean => end - start < 1;

/** The same part of a flipped layer, seen from the other side. */
const mirrored = (range: Range, size: number, isFlipped = false): Range =>
  isFlipped ? { end: size - range.start, start: size - range.end } : range;

export type CroppableLayer = Pick<
  ImageLayer,
  | "fillMode"
  | "flipHorizontal"
  | "flipVertical"
  | "height"
  | "scaleX"
  | "scaleY"
  | "width"
  | "x"
  | "y"
>;

/** Null when nothing of the picture is inside the crop. */
export function cropPlan(
  layer: CroppableLayer,
  picture: Size,
  crop: Box
): { layer: Box; source: Box } | null {
  const across = {
    end: Math.min(crop.x + crop.width, layer.x + layer.width * layer.scaleX),
    start: Math.max(crop.x, layer.x),
  };
  const down = {
    end: Math.min(crop.y + crop.height, layer.y + layer.height * layer.scaleY),
    start: Math.max(crop.y, layer.y),
  };
  if (isEmpty(across) || isEmpty(down)) {
    return null;
  }
  // Canvas units, then the layer's own unflipped units, then picture pixels
  const { flipHorizontal, flipVertical, height, scaleX, scaleY, width } = layer;
  const u = mirrored(
    {
      end: (across.end - layer.x) / scaleX,
      start: (across.start - layer.x) / scaleX,
    },
    width,
    flipHorizontal
  );
  const v = mirrored(
    {
      end: (down.end - layer.y) / scaleY,
      start: (down.start - layer.y) / scaleY,
    },
    height,
    flipVertical
  );
  const map = getLayerBitmapMapping(layer, picture.width, picture.height);
  const px = {
    end: Math.min(picture.width, map.originX + u.end * map.kx),
    start: Math.max(0, map.originX + u.start * map.kx),
  };
  const py = {
    end: Math.min(picture.height, map.originY + v.end * map.ky),
    start: Math.max(0, map.originY + v.start * map.ky),
  };
  if (isEmpty(px) || isEmpty(py)) {
    return null;
  }
  // And back, so the kept pixels stay where they were
  const kept = mirrored(
    {
      end: (px.end - map.originX) / map.kx,
      start: (px.start - map.originX) / map.kx,
    },
    width,
    flipHorizontal
  );
  const keptDown = mirrored(
    {
      end: (py.end - map.originY) / map.ky,
      start: (py.start - map.originY) / map.ky,
    },
    height,
    flipVertical
  );
  return {
    layer: {
      height: keptDown.end - keptDown.start,
      width: kept.end - kept.start,
      x: layer.x + kept.start * scaleX,
      y: layer.y + keptDown.start * scaleY,
    },
    source: {
      height: py.end - py.start,
      width: px.end - px.start,
      x: px.start,
      y: py.start,
    },
  };
}

/** The changes that crop the layer, or null when nothing would be left. */
export function croppedLayer(
  layer: ImageLayer,
  img: HTMLImageElement,
  crop: Box
): Partial<ImageLayer> | null {
  const plan = cropPlan(
    layer,
    {
      height: img.naturalHeight || img.height,
      width: img.naturalWidth || img.width,
    },
    crop
  );
  if (!plan) {
    return null;
  }
  const { source } = plan;
  const canvas = document.createElement("canvas");
  // The picture's own resolution, not the size on the canvas
  canvas.width = Math.max(1, Math.round(source.width));
  canvas.height = Math.max(1, Math.round(source.height));
  canvas
    .getContext("2d")
    ?.drawImage(
      img,
      source.x,
      source.y,
      source.width,
      source.height,
      0,
      0,
      canvas.width,
      canvas.height
    );
  return { ...plan.layer, dataUrl: canvas.toDataURL("image/png") };
}
