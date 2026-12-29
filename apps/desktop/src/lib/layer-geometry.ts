/**
 * Layer geometry: the true visual box of every layer type and the editable
 * "frame" of the Position panel. The align, distribute and nudge maths are in
 * layer-arrange.ts.
 *
 * Pure functions only (no store, no Konva): the store actions, the panels and
 * the canvas all call these, so a number shown in the panel, an align on the
 * canvas and a nudge agree to the pixel.
 *
 * Model conventions this module encodes (they mirror
 * components/editor/layer-renderers.tsx):
 * - Every node is drawn at (x, y), rotated by `rotation` degrees around that
 *   point, scaled by scaleX/scaleY before the rotation.
 * - image, animated-image, draw, svg and rect shapes span 0..width, 0..height
 *   from (x, y). Ellipse, polygon and star are CENTRED on (x, y) (note B30):
 *   an ellipse spans -width/2..width/2, a polygon or star spans its vertices.
 * - Text has no stored height: Konva measures it after wrapping. Callers pass
 *   a TextMeasure (the live Konva node); without one the height is estimated.
 *   Text is never drawn with scaleX/scaleY (the transformer folds scale into
 *   width and fontSize), and a text background adds its padding on all sides.
 * - Group headers draw nothing; a group's box is the union of its visible
 *   descendants (children are stored with groupId = the header id).
 * Strokes and shadows are not part of the box (Canva aligns by the shape).
 */
import type { Layer, TextLayer } from "@/stores/use-editor-store";

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextBoxSize {
  width: number;
  height: number;
}

/** Measured size of a text node (Konva Text width/height), null if unknown. */
export type TextMeasure = (layer: TextLayer) => TextBoxSize | null;

/**
 * Editable frame of one layer, as the Position panel shows it: the visual box
 * BEFORE rotation (width, height) and its top-left (x, y) when the box is
 * rotated by `rotation` around its own centre. For an unrotated layer this is
 * exactly the visual bounding box.
 */
export interface LayerFrame {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

export const DEFAULT_TEXT_WIDTH = 300;
export const DEFAULT_TEXT_BACKGROUND_PADDING = 4;
const MIN_LAYER_SIZE = 10;
const EPSILON = 1e-9;
/** Average glyph advance in em, only for the no-measurer text height estimate. */
const AVG_CHAR_WIDTH_EM = 0.5;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

// ── Shape vertices (shared with lib/canvas-renderer.ts) ──────────────────────

/** Vertices of Konva.RegularPolygon (Konva _getPoints), centred on (0, 0). */
export const regularPolygonPoints = (
  radius: number,
  sides: number
): Point[] => {
  const points: Point[] = [];
  if (sides < 3) {
    return points;
  }
  for (let n = 0; n < sides; n++) {
    const a = (n * 2 * Math.PI) / sides;
    points.push({ x: radius * Math.sin(a), y: -radius * Math.cos(a) });
  }
  return points;
};

/** Vertices of Konva.Star (Konva _sceneFunc), centred on (0, 0). */
export const starShapePoints = (
  outerRadius: number,
  innerRadius: number,
  numPoints: number
): Point[] => {
  const points: Point[] = [];
  if (numPoints < 2) {
    return points;
  }
  for (let n = 0; n < numPoints * 2; n++) {
    const radius = n % 2 === 0 ? outerRadius : innerRadius;
    const a = (n * Math.PI) / numPoints;
    points.push({ x: radius * Math.sin(a), y: -radius * Math.cos(a) });
  }
  return points;
};

// ── Rect helpers ─────────────────────────────────────────────────────────────

export const boundsOfPoints = (points: readonly Point[]): Rect | null => {
  if (points.length === 0) {
    return null;
  }
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
};

export const unionRects = (rects: readonly Rect[]): Rect | null => {
  const corners: Point[] = [];
  for (const r of rects) {
    corners.push({ x: r.x, y: r.y }, { x: r.x + r.width, y: r.y + r.height });
  }
  return boundsOfPoints(corners);
};

const rectCorners = (r: Rect): Point[] => [
  { x: r.x, y: r.y },
  { x: r.x + r.width, y: r.y },
  { x: r.x + r.width, y: r.y + r.height },
  { x: r.x, y: r.y + r.height },
];

// ── Text size ────────────────────────────────────────────────────────────────

/**
 * Fallback text height when no live node can be measured (hidden layer, no
 * canvas mounted): wrapped line count from an average glyph width, times
 * fontSize * lineHeight, which is how Konva sizes a Text node.
 */
export const estimateTextHeight = (layer: TextLayer): number => {
  const width = layer.width ?? DEFAULT_TEXT_WIDTH;
  const charWidth =
    layer.fontSize * AVG_CHAR_WIDTH_EM + (layer.letterSpacing ?? 0);
  const charsPerLine = Math.max(1, Math.floor(width / Math.max(1, charWidth)));
  let lines = 0;
  for (const paragraph of layer.text.split("\n")) {
    lines += Math.max(1, Math.ceil(paragraph.length / charsPerLine));
  }
  return lines * layer.fontSize * (layer.lineHeight ?? 1);
};

export const getTextBoxSize = (
  layer: TextLayer,
  measure?: TextMeasure
): TextBoxSize =>
  measure?.(layer) ?? {
    width: layer.width ?? DEFAULT_TEXT_WIDTH,
    height: estimateTextHeight(layer),
  };

const hasTextBackground = (layer: TextLayer): boolean =>
  !!layer.backgroundColor && layer.backgroundColor.trim() !== "";

const textBackgroundPadding = (layer: TextLayer): number =>
  hasTextBackground(layer)
    ? (layer.backgroundPadding ?? DEFAULT_TEXT_BACKGROUND_PADDING)
    : 0;

/** Smallest wrap width of a text box (same floor as the canvas transformer). */
export const minTextBoxWidth = (fontSize: number): number =>
  Math.max(MIN_LAYER_SIZE, fontSize);

// ── Local geometry (unscaled, unrotated, relative to the node origin) ────────

/**
 * Outline points of a layer in its own unscaled space, or null for a group.
 * Ellipses return their box corners here; their exact rotated bounds are
 * computed analytically in getLayerBounds.
 */
const getLocalOutline = (
  layer: Layer,
  measure?: TextMeasure
): Point[] | null => {
  switch (layer.type) {
    case "group":
      return null;
    case "text": {
      const size = getTextBoxSize(layer, measure);
      const p = textBackgroundPadding(layer);
      return rectCorners({
        x: -p,
        y: -p,
        width: size.width + p * 2,
        height: size.height + p * 2,
      });
    }
    case "shape": {
      if (layer.shapeType === "ellipse") {
        return rectCorners({
          x: -layer.width / 2,
          y: -layer.height / 2,
          width: layer.width,
          height: layer.height,
        });
      }
      const radius = Math.min(layer.width, layer.height) / 2;
      if (layer.shapeType === "polygon") {
        return regularPolygonPoints(radius, layer.sides ?? 6);
      }
      if (layer.shapeType === "star") {
        return starShapePoints(
          radius,
          radius * (layer.innerRadiusRatio ?? 0.5),
          layer.starPoints ?? 5
        );
      }
      return rectCorners({
        x: 0,
        y: 0,
        width: layer.width,
        height: layer.height,
      });
    }
    default:
      return rectCorners({
        x: 0,
        y: 0,
        width: layer.width,
        height: layer.height,
      });
  }
};

/** Unscaled local box of a layer (relative to its x/y), null for a group. */
export const getLocalBox = (
  layer: Layer,
  measure?: TextMeasure
): Rect | null => {
  const outline = getLocalOutline(layer, measure);
  return outline ? boundsOfPoints(outline) : null;
};

/** Scale the renderer really applies (text nodes are drawn unscaled). */
export const getRenderScale = (layer: Layer): { sx: number; sy: number } =>
  layer.type === "text"
    ? { sx: 1, sy: 1 }
    : { sx: layer.scaleX ?? 1, sy: layer.scaleY ?? 1 };

/** Node-local point (already scaled) to canvas coordinates. */
const rotateAndPlace = (origin: Point, rotation: number, p: Point): Point => {
  const r = toRadians(rotation);
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return {
    x: origin.x + p.x * cos - p.y * sin,
    y: origin.y + p.x * sin + p.y * cos,
  };
};

// ── Visual bounds ────────────────────────────────────────────────────────────

/**
 * Axis-aligned visual bounding box of one non-group layer on the canvas,
 * with scale and rotation applied. Null for a group header.
 */
export const getLayerBounds = (
  layer: Layer,
  measure?: TextMeasure
): Rect | null => {
  if (layer.type === "group") {
    return null;
  }
  const { sx, sy } = getRenderScale(layer);
  if (layer.type === "shape" && layer.shapeType === "ellipse") {
    // Exact box of a rotated ellipse centred on (x, y)
    const rx = (layer.width / 2) * Math.abs(sx);
    const ry = (layer.height / 2) * Math.abs(sy);
    const r = toRadians(layer.rotation);
    const halfW = Math.sqrt((rx * Math.cos(r)) ** 2 + (ry * Math.sin(r)) ** 2);
    const halfH = Math.sqrt((rx * Math.sin(r)) ** 2 + (ry * Math.cos(r)) ** 2);
    return {
      x: layer.x - halfW,
      y: layer.y - halfH,
      width: halfW * 2,
      height: halfH * 2,
    };
  }
  const outline = getLocalOutline(layer, measure);
  if (!outline) {
    return null;
  }
  const origin = { x: layer.x, y: layer.y };
  return boundsOfPoints(
    outline.map((p) =>
      rotateAndPlace(origin, layer.rotation, { x: p.x * sx, y: p.y * sy })
    )
  );
};

/** Every descendant of a group header (nested groups included), stack order. */
export const getGroupDescendants = (
  layers: readonly Layer[],
  groupId: string
): Layer[] => {
  const groupIds = new Set([groupId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const l of layers) {
      if (
        l.type === "group" &&
        l.groupId &&
        groupIds.has(l.groupId) &&
        !groupIds.has(l.id)
      ) {
        groupIds.add(l.id);
        grew = true;
      }
    }
  }
  return layers.filter(
    (l) => l.groupId !== undefined && groupIds.has(l.groupId)
  );
};

/**
 * Visual box of any layer in its stack: a group is the union of its visible
 * descendants (hidden children are not drawn, so they do not count).
 */
export const getStackLayerBounds = (
  layers: readonly Layer[],
  layer: Layer,
  measure?: TextMeasure
): Rect | null => {
  if (layer.type !== "group") {
    return getLayerBounds(layer, measure);
  }
  const boxes: Rect[] = [];
  for (const child of getGroupDescendants(layers, layer.id)) {
    if (!child.visible) {
      continue;
    }
    const box = getLayerBounds(child, measure);
    if (box) {
      boxes.push(box);
    }
  }
  return unionRects(boxes);
};

// ── Frame (Position panel) ───────────────────────────────────────────────────

/** Scaled local box: the box in node space after scale, before rotation. */
const scaledLocalBox = (box: Rect, sx: number, sy: number): Rect => {
  const x0 = Math.min(box.x * sx, (box.x + box.width) * sx);
  const y0 = Math.min(box.y * sy, (box.y + box.height) * sy);
  return {
    x: x0,
    y: y0,
    width: box.width * Math.abs(sx),
    height: box.height * Math.abs(sy),
  };
};

/** Frame of a non-group layer (see LayerFrame), null for a group. */
export const getLayerFrame = (
  layer: Layer,
  measure?: TextMeasure
): LayerFrame | null => {
  const box = getLocalBox(layer, measure);
  if (!box) {
    return null;
  }
  const { sx, sy } = getRenderScale(layer);
  const scaled = scaledLocalBox(box, sx, sy);
  const centre = rotateAndPlace({ x: layer.x, y: layer.y }, layer.rotation, {
    x: scaled.x + scaled.width / 2,
    y: scaled.y + scaled.height / 2,
  });
  return {
    x: centre.x - scaled.width / 2,
    y: centre.y - scaled.height / 2,
    width: scaled.width,
    height: scaled.height,
    rotation: layer.rotation,
  };
};

/** Layer fields that place a layer: what frameToLayerUpdate returns. */
export interface LayerPlacement {
  x: number;
  y: number;
  rotation: number;
  scaleX?: number;
  scaleY?: number;
  /** Text only: new wrap width. */
  width?: number;
}

/**
 * Layer fields that make the layer's frame equal `next`. Rotation turns the
 * box around its centre; width and height change the scale (or the wrap width
 * of a text; a text's height follows its content and is not settable).
 * Returns null for a group header (move its children instead).
 */
export const frameToLayerUpdate = (
  layer: Layer,
  next: LayerFrame,
  measure?: TextMeasure
): LayerPlacement | null => {
  const box = getLocalBox(layer, measure);
  if (!box) {
    return null;
  }
  const placement: LayerPlacement = {
    x: layer.x,
    y: layer.y,
    rotation: next.rotation,
  };
  let newBox = box;
  let { sx, sy } = getRenderScale(layer);

  if (layer.type === "text") {
    const current = layer.width ?? DEFAULT_TEXT_WIDTH;
    const pad = textBackgroundPadding(layer);
    const wanted = Math.max(
      minTextBoxWidth(layer.fontSize),
      next.width - pad * 2
    );
    if (Math.abs(wanted - current) > EPSILON) {
      placement.width = wanted;
      // Height after re-wrapping is unknown until Konva lays it out; keep it
      newBox = { ...box, width: box.width + (wanted - current) };
    }
  } else {
    const signX = sx < 0 ? -1 : 1;
    const signY = sy < 0 ? -1 : 1;
    if (box.width > EPSILON && next.width > 0) {
      sx = (signX * next.width) / box.width;
    }
    if (box.height > EPSILON && next.height > 0) {
      sy = (signY * next.height) / box.height;
    }
    placement.scaleX = sx;
    placement.scaleY = sy;
  }

  const scaled = scaledLocalBox(newBox, sx, sy);
  const centre = {
    x: next.x + scaled.width / 2,
    y: next.y + scaled.height / 2,
  };
  // origin = centre - R(rotation) * localCentre
  const localCentre = {
    x: scaled.x + scaled.width / 2,
    y: scaled.y + scaled.height / 2,
  };
  const rotatedCentre = rotateAndPlace(
    { x: 0, y: 0 },
    next.rotation,
    localCentre
  );
  placement.x = centre.x - rotatedCentre.x;
  placement.y = centre.y - rotatedCentre.y;
  return placement;
};

/**
 * Frame after changing one field, keeping the aspect ratio when asked
 * (width drives height and the other way round).
 */
export const resizeFrame = (
  frame: LayerFrame,
  field: "width" | "height",
  value: number,
  keepAspect: boolean
): LayerFrame => {
  const size = Math.max(1, value);
  if (field === "width") {
    const height =
      keepAspect && frame.width > EPSILON
        ? (frame.height * size) / frame.width
        : frame.height;
    return { ...frame, width: size, height };
  }
  const width =
    keepAspect && frame.height > EPSILON
      ? (frame.width * size) / frame.height
      : frame.width;
  return { ...frame, width, height: size };
};
