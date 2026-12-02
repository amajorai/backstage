/**
 * A layer's shadow or glow as the canvas draws it, in the layer's own SVG
 * units. Konva applies shadows in device pixels (Context._applyShadow): the
 * offset is scaled by the node's scale but not turned by its rotation, and the
 * blur is scaled by min(|scaleX|, |scaleY|). An SVG filter works in the
 * layer's rotated and scaled user space, so the offset is turned back and the
 * scale divided out here. Canvas shadowBlur is twice the Gaussian sigma.
 */
import { type ShadowSpec, toDeviceShadow } from "@/lib/image-layer-composite";
import type { Layer } from "@/stores/use-editor-store";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Offset and Gaussian sigma per axis in layer units. */
export interface LocalShadow {
  dx: number;
  dy: number;
  sigmaX: number;
  sigmaY: number;
}

/** Konva draws text unscaled (scale is folded into width and font size). */
export const layerScale = (
  layer: Pick<Layer, "type" | "scaleX" | "scaleY">
): { sx: number; sy: number } =>
  layer.type === "text"
    ? { sx: 1, sy: 1 }
    : { sx: layer.scaleX || 1, sy: layer.scaleY || 1 };

export const localShadow = (
  shadow: ShadowSpec,
  layer: Pick<Layer, "type" | "scaleX" | "scaleY" | "rotation">
): LocalShadow => {
  const { sx, sy } = layerScale(layer);
  const device = toDeviceShadow(shadow, sx, sy);
  const angle = (-(layer.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    dx: (device.offsetX * cos - device.offsetY * sin) / sx,
    dy: (device.offsetX * sin + device.offsetY * cos) / sy,
    sigmaX: device.blur / 2 / Math.abs(sx),
    sigmaY: device.blur / 2 / Math.abs(sy),
  };
};

/** Gaussian blur reaches about three sigma. */
const BLUR_REACH = 3;

/** The filter region: the drawing's box grown by the blur and the offset. */
export const shadowRegion = (bounds: Box, shadow: LocalShadow): Box => {
  const reachX = BLUR_REACH * shadow.sigmaX;
  const reachY = BLUR_REACH * shadow.sigmaY;
  return {
    x: bounds.x - reachX + Math.min(0, shadow.dx),
    y: bounds.y - reachY + Math.min(0, shadow.dy),
    width: bounds.width + 2 * reachX + Math.abs(shadow.dx),
    height: bounds.height + 2 * reachY + Math.abs(shadow.dy),
  };
};
