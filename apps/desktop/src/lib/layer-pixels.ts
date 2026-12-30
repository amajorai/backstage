// The pixels of an image layer as the canvas shows them, and a selection of
// them cut out of the picture at the picture's own size.
import type { Size } from "@/lib/export-options";
import { getLayerBitmapMapping } from "@/lib/image-layer-mapping";
import type { ImageLayer } from "@/stores/use-editor-store";

type PictureLayer = Pick<
  ImageLayer,
  "fillMode" | "flipHorizontal" | "flipVertical" | "height" | "width"
>;

function canvasContext({ height, width }: Size): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("No canvas to draw the picture on");
  }
  return ctx;
}

/** Whole pixels, one for each unit of the layer. */
export const layerPixelSize = ({ height, width }: Size): Size => ({
  height: Math.max(1, Math.round(height)),
  width: Math.max(1, Math.round(width)),
});

export function layerPixels(
  layer: PictureLayer,
  img: HTMLImageElement
): ImageData {
  const size = layerPixelSize(layer);
  const ctx = canvasContext(size);
  const { naturalHeight, naturalWidth } = img;
  const map = getLayerBitmapMapping(layer, naturalWidth, naturalHeight);
  if (layer.flipHorizontal) {
    ctx.translate(size.width, 0);
    ctx.scale(-1, 1);
  }
  if (layer.flipVertical) {
    ctx.translate(0, size.height);
    ctx.scale(1, -1);
  }
  ctx.drawImage(
    img,
    -map.originX / map.kx,
    -map.originY / map.ky,
    naturalWidth / map.kx,
    naturalHeight / map.ky
  );
  return ctx.getImageData(0, 0, size.width, size.height);
}

interface Axis {
  isFlipped?: boolean;
  /** Picture pixels in one unit of the layer. */
  k: number;
  origin: number;
  picture: number;
  size: number;
}

/** For each picture pixel along one side: the layer pixel it is shown at. */
export const shownAt = ({ isFlipped, k, origin, picture, size }: Axis) =>
  Array.from({ length: picture }, (_, pixel) => {
    const at = Math.floor((pixel + 0.5 - origin) / k);
    return isFlipped ? size - 1 - at : at;
  });

/** The picture without the selected part. `mask`: one byte per layer pixel. */
export function withoutSelection(
  layer: PictureLayer,
  img: HTMLImageElement,
  mask: Uint8Array
): string {
  const { naturalHeight: height, naturalWidth: width } = img;
  const size = layerPixelSize(layer);
  const map = getLayerBitmapMapping(layer, width, height);
  const columns = shownAt({
    isFlipped: layer.flipHorizontal,
    k: map.kx,
    origin: map.originX,
    picture: width,
    size: size.width,
  });
  const rows = shownAt({
    isFlipped: layer.flipVertical,
    k: map.ky,
    origin: map.originY,
    picture: height,
    size: size.height,
  });
  const ctx = canvasContext({ height, width });
  ctx.drawImage(img, 0, 0);
  const pixels = ctx.getImageData(0, 0, width, height);
  for (const [y, row] of rows.entries()) {
    for (const [x, column] of columns.entries()) {
      const isShown = column >= 0 && column < size.width;
      if (isShown && mask[row * size.width + column]) {
        pixels.data[(y * width + x) * 4 + 3] = 0;
      }
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return ctx.canvas.toDataURL("image/png");
}
