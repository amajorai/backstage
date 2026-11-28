// What an agent is told about a layer, and what it may change on one.
// Pure functions: no store, no DOM.

import type { Layer } from "@/stores/use-editor-store";

export interface LayerBounds {
  /**
   * True when the size is an estimate (text: the height depends on how the
   * renderer wraps the lines).
   */
  approximate?: boolean;
  height: number;
  /** Degrees, around the top-left corner of the box. */
  rotation: number;
  width: number;
  x: number;
  y: number;
}

const DEFAULT_LINE_HEIGHT = 1.2;
/** Average glyph width as a fraction of the font size, for the estimate. */
const AVERAGE_GLYPH_WIDTH = 0.55;

const round = (value: number): number => Math.round(value * 100) / 100;

const estimateTextLines = (
  text: string,
  boxWidth: number,
  fontSize: number
): number => {
  const glyph = Math.max(1, fontSize * AVERAGE_GLYPH_WIDTH);
  const perLine = Math.max(1, Math.floor(boxWidth / glyph));
  let lines = 0;
  for (const paragraph of text.split("\n")) {
    lines += Math.max(1, Math.ceil(paragraph.length / perLine));
  }
  return Math.max(1, lines);
};

/** The unrotated box of a layer in canvas pixels, plus its rotation. */
export const layerBounds = (
  layer: Layer,
  all: readonly Layer[]
): LayerBounds => {
  if (layer.type === "group") {
    const children = all.filter((other) => other.groupId === layer.id);
    if (children.length === 0) {
      return { x: layer.x, y: layer.y, width: 0, height: 0, rotation: 0 };
    }
    let left = Number.POSITIVE_INFINITY;
    let top = Number.POSITIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    for (const child of children) {
      const box = layerBounds(child, all);
      left = Math.min(left, box.x);
      top = Math.min(top, box.y);
      right = Math.max(right, box.x + box.width);
      bottom = Math.max(bottom, box.y + box.height);
    }
    return {
      x: round(left),
      y: round(top),
      width: round(right - left),
      height: round(bottom - top),
      rotation: 0,
      approximate: true,
    };
  }
  if (layer.type === "text") {
    const lineHeight = layer.lineHeight ?? DEFAULT_LINE_HEIGHT;
    const lines = estimateTextLines(layer.text, layer.width, layer.fontSize);
    return {
      x: round(layer.x),
      y: round(layer.y),
      width: round(layer.width * layer.scaleX),
      height: round(lines * layer.fontSize * lineHeight * layer.scaleY),
      rotation: layer.rotation,
      approximate: true,
    };
  }
  return {
    x: round(layer.x),
    y: round(layer.y),
    width: round(layer.width * layer.scaleX),
    height: round(layer.height * layer.scaleY),
    rotation: layer.rotation,
  };
};

const typeDetails = (
  layer: Layer,
  all: readonly Layer[]
): Record<string, unknown> => {
  switch (layer.type) {
    case "text":
      return {
        text: layer.text,
        width: layer.width,
        fontSize: layer.fontSize,
        fontFamily: layer.fontFamily,
        fontStyle: layer.fontStyle,
        fill: layer.fill,
        stroke: layer.stroke,
        strokeWidth: layer.strokeWidth,
        align: layer.align ?? "left",
        lineHeight: layer.lineHeight ?? DEFAULT_LINE_HEIGHT,
        letterSpacing: layer.letterSpacing ?? 0,
        textDecoration: layer.textDecoration ?? "",
        textTransform: layer.textTransform ?? "none",
        shadowColor: layer.shadowColor,
        shadowBlur: layer.shadowBlur,
        shadowOffsetX: layer.shadowOffsetX,
        shadowOffsetY: layer.shadowOffsetY,
        backgroundColor: layer.backgroundColor ?? null,
        backgroundPadding: layer.backgroundPadding ?? 0,
        backgroundCornerRadius: layer.backgroundCornerRadius ?? 0,
      };
    case "shape":
      return {
        shapeType: layer.shapeType,
        width: layer.width,
        height: layer.height,
        fill: layer.fill,
        stroke: layer.stroke,
        strokeWidth: layer.strokeWidth,
        cornerRadius: layer.cornerRadius,
        ...(layer.sides === undefined ? {} : { sides: layer.sides }),
        ...(layer.starPoints === undefined
          ? {}
          : { starPoints: layer.starPoints }),
        ...(layer.innerRadiusRatio === undefined
          ? {}
          : { innerRadiusRatio: layer.innerRadiusRatio }),
      };
    case "image":
      // The pixels are left out on purpose: use backstage_screenshot_canvas.
      return {
        width: layer.width,
        height: layer.height,
        cornerRadius: layer.cornerRadius,
        flipHorizontal: layer.flipHorizontal ?? false,
        flipVertical: layer.flipVertical ?? false,
        adjustments: layer.adjustments ?? null,
        shadowColor: layer.shadowColor ?? null,
        shadowBlur: layer.shadowBlur ?? 0,
        shadowOffsetX: layer.shadowOffsetX ?? 0,
        shadowOffsetY: layer.shadowOffsetY ?? 0,
      };
    case "animated-image":
      return {
        width: layer.width,
        height: layer.height,
        cornerRadius: layer.cornerRadius,
        frameCount: layer.frames.length,
        adjustments: layer.adjustments ?? null,
      };
    case "draw":
      return {
        width: layer.width,
        height: layer.height,
        adjustments: layer.adjustments ?? null,
      };
    case "svg":
      return {
        width: layer.width,
        height: layer.height,
        colorMap: layer.colorMap,
      };
    case "group":
      return {
        collapsed: layer.collapsed,
        childIds: all
          .filter((other) => other.groupId === layer.id)
          .map((other) => other.id),
      };
    default:
      return {};
  }
};

/** Everything `backstage_get_editor_state` reports about one layer. */
export const describeLayer = (
  layer: Layer,
  all: readonly Layer[]
): Record<string, unknown> => ({
  id: layer.id,
  name: layer.name,
  type: layer.type,
  x: layer.x,
  y: layer.y,
  rotation: layer.rotation,
  scaleX: layer.scaleX,
  scaleY: layer.scaleY,
  opacity: layer.opacity,
  visible: layer.visible,
  locked: layer.locked,
  ...(layer.groupId ? { groupId: layer.groupId } : {}),
  ...typeDetails(layer, all),
  bounds: layerBounds(layer, all),
});

const COMMON_KEYS = [
  "x",
  "y",
  "rotation",
  "opacity",
  "visible",
  "locked",
  "name",
] as const;

const TEXT_KEYS = [
  "text",
  "width",
  "fontSize",
  "fontFamily",
  "fontStyle",
  "fill",
  "stroke",
  "strokeWidth",
  "align",
  "lineHeight",
  "letterSpacing",
  "textDecoration",
  "textTransform",
  "shadowColor",
  "shadowBlur",
  "shadowOffsetX",
  "shadowOffsetY",
  "backgroundColor",
  "backgroundPadding",
  "backgroundCornerRadius",
] as const;

const SHAPE_KEYS = [
  "width",
  "height",
  "fill",
  "stroke",
  "strokeWidth",
  "cornerRadius",
  "sides",
  "starPoints",
  "innerRadiusRatio",
] as const;

const IMAGE_KEYS = [
  "width",
  "height",
  "cornerRadius",
  "flipHorizontal",
  "flipVertical",
  "shadowColor",
  "shadowBlur",
  "shadowOffsetX",
  "shadowOffsetY",
] as const;

const SIZE_KEYS = ["width", "height"] as const;

const TYPE_KEYS: Record<Layer["type"], readonly string[]> = {
  text: TEXT_KEYS,
  shape: SHAPE_KEYS,
  image: IMAGE_KEYS,
  "animated-image": [...SIZE_KEYS, "cornerRadius"],
  draw: SIZE_KEYS,
  svg: SIZE_KEYS,
  group: [],
};

/** The property names `backstage_update_layer` accepts for a layer type. */
export const allowedUpdateKeys = (type: Layer["type"]): string[] => [
  ...COMMON_KEYS,
  ...TYPE_KEYS[type],
];

/**
 * Null when every key of `updates` belongs to the layer's type, else a
 * sentence naming the refused keys and the accepted ones.
 */
export const checkLayerUpdates = (
  layer: Layer,
  updates: Record<string, unknown>
): string | null => {
  const keys = Object.keys(updates);
  if (keys.length === 0) {
    return "updates is empty: give at least one property to change";
  }
  const allowed = allowedUpdateKeys(layer.type);
  const refused = keys.filter((key) => !allowed.includes(key));
  if (refused.length === 0) {
    return null;
  }
  return `A ${layer.type} layer has no ${refused.join(", ")}. It accepts ${allowed.join(", ")}.`;
};

/** True when the layer is a rectangle that fills the whole canvas, unrotated. */
export const isFullCanvasRect = (
  layer: Layer,
  canvasWidth: number,
  canvasHeight: number
): boolean =>
  layer.type === "shape" &&
  layer.shapeType === "rect" &&
  layer.rotation === 0 &&
  layer.x <= 0 &&
  layer.y <= 0 &&
  layer.x + layer.width * layer.scaleX >= canvasWidth &&
  layer.y + layer.height * layer.scaleY >= canvasHeight;

export interface ScreenshotSize {
  height: number;
  /** Output pixels per canvas pixel. */
  scale: number;
  width: number;
}

export const SCREENSHOT_MIN_EDGE = 256;
export const SCREENSHOT_MAX_EDGE = 1568;
export const SCREENSHOT_DEFAULT_EDGE = 1024;

/**
 * Size of a screenshot whose long edge is at most `maxEdge` (clamped to
 * 256..1568). A canvas that is already smaller is never enlarged.
 */
export const screenshotSize = (
  canvasWidth: number,
  canvasHeight: number,
  maxEdge: number = SCREENSHOT_DEFAULT_EDGE
): ScreenshotSize => {
  const edge = Math.min(
    SCREENSHOT_MAX_EDGE,
    Math.max(SCREENSHOT_MIN_EDGE, Math.round(maxEdge))
  );
  const longEdge = Math.max(1, canvasWidth, canvasHeight);
  const scale = Math.min(1, edge / longEdge);
  return {
    width: Math.max(1, Math.round(canvasWidth * scale)),
    height: Math.max(1, Math.round(canvasHeight * scale)),
    scale,
  };
};
