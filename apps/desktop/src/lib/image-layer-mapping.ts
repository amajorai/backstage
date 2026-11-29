/**
 * Mapping between an image layer's local units and its bitmap pixels.
 *
 * Image layers are often shown smaller (or larger) than their bitmap: images
 * added by drop, gallery or upscale get `layer.width` < `naturalWidth` while
 * `scaleX` stays 1. Code that turns on-canvas positions into bitmap pixels
 * (crop, brush, smart crop) must go through this mapping instead of assuming
 * one layer unit is one pixel (B21, B46, B13).
 *
 * Local units are the layer's own, unflipped, unscaled space:
 * 0..layer.width by 0..layer.height, before scaleX/scaleY and rotation.
 * bitmapX = originX + u * kx, bitmapY = originY + v * ky.
 *
 * The math mirrors ImageLayerComponent in components/editor/layer-renderers.tsx
 * (fillMode "stretch", "fill" via Konva crop, "fit" via render size + offset).
 */
export interface LayerBitmapMapping {
  originX: number;
  originY: number;
  kx: number;
  ky: number;
}

export interface MappableLayerBox {
  width: number;
  height: number;
  fillMode?: "fit" | "fill" | "stretch";
}

export const getLayerBitmapMapping = (
  layer: MappableLayerBox,
  naturalWidth: number,
  naturalHeight: number
): LayerBitmapMapping => {
  const w = layer.width > 0 ? layer.width : naturalWidth;
  const h = layer.height > 0 ? layer.height : naturalHeight;
  if (!(naturalWidth > 0 && naturalHeight > 0 && w > 0 && h > 0)) {
    return { originX: 0, originY: 0, kx: 1, ky: 1 };
  }
  const mode = layer.fillMode ?? "stretch";
  const containerAspect = w / h;
  const imageAspect = naturalWidth / naturalHeight;

  if (mode === "fill") {
    if (imageAspect > containerAspect) {
      const srcW = naturalHeight * containerAspect;
      return {
        originX: (naturalWidth - srcW) / 2,
        originY: 0,
        kx: srcW / w,
        ky: naturalHeight / h,
      };
    }
    const srcH = naturalWidth / containerAspect;
    return {
      originX: 0,
      originY: (naturalHeight - srcH) / 2,
      kx: naturalWidth / w,
      ky: srcH / h,
    };
  }

  if (mode === "fit") {
    if (imageAspect > containerAspect) {
      const renderHeight = w / imageAspect;
      const k = naturalWidth / w;
      return {
        originX: 0,
        originY: -((h - renderHeight) / 2) * k,
        kx: k,
        ky: k,
      };
    }
    const renderWidth = h * imageAspect;
    const k = naturalHeight / h;
    return {
      originX: -((w - renderWidth) / 2) * k,
      originY: 0,
      kx: k,
      ky: k,
    };
  }

  return {
    originX: 0,
    originY: 0,
    kx: naturalWidth / w,
    ky: naturalHeight / h,
  };
};
