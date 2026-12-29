// Shared layer builders of the layer geometry and arrange tests.

import type { Rect, TextMeasure } from "@/lib/layer-geometry";
import type {
  GroupLayer,
  ImageLayer,
  ShapeLayer,
  TextLayer,
} from "@/stores/use-editor-store";

const base = {
  visible: true,
  locked: false,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
};

export const rect = (
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Partial<ShapeLayer> = {}
): ShapeLayer => ({
  ...base,
  id,
  name: id,
  type: "shape",
  shapeType: "rect",
  x,
  y,
  width,
  height,
  fill: "#000",
  stroke: "",
  strokeWidth: 0,
  cornerRadius: 0,
  ...extra,
});

export const image = (
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Partial<ImageLayer> = {}
): ImageLayer => ({
  ...base,
  id,
  name: id,
  type: "image",
  dataUrl: "",
  x,
  y,
  width,
  height,
  cornerRadius: 0,
  ...extra,
});

export const text = (
  id: string,
  extra: Partial<TextLayer> = {}
): TextLayer => ({
  ...base,
  id,
  name: id,
  type: "text",
  text: "Hello",
  x: 10,
  y: 20,
  width: 300,
  fontSize: 40,
  fontFamily: "Inter",
  fontStyle: "normal",
  fill: "#fff",
  stroke: "",
  strokeWidth: 0,
  shadowColor: "",
  shadowBlur: 0,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  ...extra,
});

export const group = (
  id: string,
  extra: Partial<GroupLayer> = {}
): GroupLayer => ({
  ...base,
  id,
  name: id,
  type: "group",
  x: 0,
  y: 0,
  collapsed: false,
  ...extra,
});

/** Rect rounded to 6 decimals, so float noise does not fail toEqual. */
export const rounded = (r: Rect | null): Rect | null => {
  if (!r) {
    return null;
  }
  const round = (v: number): number => Math.round(v * 1e6) / 1e6 + 0;
  return {
    x: round(r.x),
    y: round(r.y),
    width: round(r.width),
    height: round(r.height),
  };
};

export const measure50: TextMeasure = (l) => ({
  width: l.width ?? 300,
  height: 50,
});
