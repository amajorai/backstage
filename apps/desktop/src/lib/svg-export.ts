/**
 * SVG export of one page, written by hand (no dependency).
 *
 * Shapes and text stay vectors: rect (rounded, per-corner radii), ellipse,
 * regular polygon and star with Konva's geometry, text laid out line by line
 * exactly like the raster exporter (lib/text-layout.ts) with its background,
 * underline, strike-through, stroke and shadow or glow. Bitmaps (photos,
 * paint, animated frames) are embedded as data URLs; when the canvas shows
 * them changed (flip, fill mode, adjustments, rounded corners) the caller
 * passes the composited bitmap. SVG layers are embedded as SVG images, so
 * they stay vector too. Shadows become feDropShadow filters.
 *
 * buildSvg is pure: bitmaps and text measuring come in through options.
 */
import { getExportLayers } from "@/lib/export-layers";
import { getImageShadow, type ShadowSpec } from "@/lib/image-layer-composite";
import {
  type Point,
  regularPolygonPoints,
  starShapePoints,
} from "@/lib/layer-geometry";
import { layoutText, type MeasureText } from "@/lib/text-layout";
import type { Layer, ShapeLayer, TextLayer } from "@/stores/use-editor-store";

export interface SvgBuildOptions {
  transparentBackground?: boolean;
  /** Measuring for a text layer, with its font and letter spacing applied. */
  measureText: (layer: TextLayer) => MeasureText;
  /** href (data URL) per image, draw, animated-image and svg layer id. */
  bitmaps: ReadonlyMap<string, string>;
  /** Displayed size of the document; the view box stays the page size. */
  outputSize?: { width: number; height: number };
}

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

/** Numbers with at most 3 decimals and no trailing zeros. */
export const svgNumber = (n: number): string => {
  const rounded = Math.round(n * 1000) / 1000;
  return Object.is(rounded, -0) ? "0" : String(rounded);
};

const XML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};
const XML_SPECIAL = /[&<>"']/g;

export const escapeXml = (value: string): string =>
  value.replace(XML_SPECIAL, (c) => XML_ESCAPES[c] ?? c);

type Attrs = Record<string, string | number | undefined | null | false>;

/** `<tag a="1" ...>` attributes, skipping empty ones, numbers via svgNumber. */
const attrs = (values: Attrs): string => {
  let out = "";
  for (const [key, value] of Object.entries(values)) {
    if (
      value === undefined ||
      value === null ||
      value === false ||
      value === ""
    ) {
      continue;
    }
    const text = typeof value === "number" ? svgNumber(value) : value;
    out += ` ${key}="${escapeXml(text)}"`;
  }
  return out;
};

const element = (tag: string, values: Attrs, children?: string): string =>
  children === undefined
    ? `<${tag}${attrs(values)}/>`
    : `<${tag}${attrs(values)}>${children}</${tag}>`;

const strokeAttrs = (layer: { stroke: string; strokeWidth: number }): Attrs =>
  layer.strokeWidth > 0 && layer.stroke
    ? { stroke: layer.stroke, "stroke-width": layer.strokeWidth }
    : {};

const pointsAttr = (points: readonly Point[]): string =>
  points.map((p) => `${svgNumber(p.x)},${svgNumber(p.y)}`).join(" ");

/** Rounded rect path, per-corner radii [tl, tr, br, bl] clamped like Konva. */
export const roundedRectD = (
  width: number,
  height: number,
  radii: [number, number, number, number]
): string => {
  const max = Math.min(width, height) / 2;
  const [tl, tr, br, bl] = radii.map((r) => Math.max(0, Math.min(r, max)));
  const n = svgNumber;
  return [
    `M${n(tl)},0`,
    `H${n(width - tr)}`,
    tr ? `A${n(tr)},${n(tr)} 0 0 1 ${n(width)},${n(tr)}` : "",
    `V${n(height - br)}`,
    br ? `A${n(br)},${n(br)} 0 0 1 ${n(width - br)},${n(height)}` : "",
    `H${n(bl)}`,
    bl ? `A${n(bl)},${n(bl)} 0 0 1 0,${n(height - bl)}` : "",
    `V${n(tl)}`,
    tl ? `A${n(tl)},${n(tl)} 0 0 1 ${n(tl)},0` : "",
    "Z",
  ]
    .filter(Boolean)
    .join(" ");
};

const rectElement = (
  width: number,
  height: number,
  radius: number | [number, number, number, number],
  paint: Attrs
): string => {
  if (Array.isArray(radius) && radius.some((r) => r > 0)) {
    return element("path", {
      d: roundedRectD(width, height, radius),
      ...paint,
    });
  }
  const r = Array.isArray(radius) ? 0 : Math.min(radius, width / 2, height / 2);
  return element("rect", { width, height, rx: r > 0 && r, ...paint });
};

const shapeElement = (layer: ShapeLayer): string => {
  const paint = { fill: layer.fill, ...strokeAttrs(layer) };
  if (layer.shapeType === "rect") {
    return rectElement(layer.width, layer.height, layer.cornerRadius, paint);
  }
  if (layer.shapeType === "ellipse") {
    // Centred on x/y like Konva's Ellipse (B30)
    return element("ellipse", {
      cx: 0,
      cy: 0,
      rx: layer.width / 2,
      ry: layer.height / 2,
      ...paint,
    });
  }
  const outer = Math.min(layer.width, layer.height) / 2;
  const points =
    layer.shapeType === "polygon"
      ? regularPolygonPoints(outer, layer.sides ?? 6)
      : starShapePoints(
          outer,
          outer * (layer.innerRadiusRatio ?? 0.5),
          layer.starPoints ?? 5
        );
  return points.length >= 3
    ? element("polygon", { points: pointsAttr(points), ...paint })
    : "";
};

const fontAttrs = (layer: TextLayer): Attrs => {
  const style = layer.fontStyle ?? "normal";
  return {
    "font-family": layer.fontFamily || "Arial",
    "font-size": layer.fontSize,
    "font-weight": style.includes("bold") && "bold",
    "font-style": style.includes("italic") && "italic",
    "letter-spacing": layer.letterSpacing ? layer.letterSpacing : undefined,
  };
};

const ANCHORS: Record<string, string> = {
  left: "start",
  center: "middle",
  right: "end",
};

/** Text lines (and their decorations) without the background. */
const textBody = (
  layer: TextLayer,
  measure: MeasureText
): { bg: string; body: string } => {
  const layout = layoutText(layer, measure);
  const bg = layout.background
    ? rectElement(
        layout.background.width,
        layout.background.height,
        layout.background.radius,
        {
          x: layout.background.x,
          y: layout.background.y,
          fill: layout.background.color,
        }
      )
    : "";
  const tspans = layout.lines
    .map((line) =>
      element(
        "tspan",
        { x: layout.anchorX, y: line.baseline },
        escapeXml(line.text)
      )
    )
    .join("");
  const text = element(
    "text",
    {
      ...fontAttrs(layer),
      fill: layer.fill,
      ...strokeAttrs(layer),
      "text-anchor": ANCHORS[layer.align ?? "left"],
      "xml:space": "preserve",
    },
    tspans
  );
  const decoration = layer.textDecoration ?? "";
  const lines: string[] = [];
  for (const line of layout.lines) {
    const offsets: number[] = [];
    if (decoration.includes("underline")) {
      offsets.push(layout.decorationOffset);
    }
    if (decoration.includes("line-through")) {
      offsets.push(-layout.decorationOffset);
    }
    for (const offset of offsets) {
      lines.push(
        element("line", {
          x1: line.left,
          y1: line.baseline + offset,
          x2: line.left + Math.round(line.width),
          y2: line.baseline + offset,
          stroke: layer.fill,
          "stroke-width": layout.decorationWidth,
        })
      );
    }
  }
  return { bg, body: text + lines.join("") };
};

/** feDropShadow for a canvas shadow (canvas blur = 2 x Gaussian sigma). */
const shadowFilter = (id: string, shadow: ShadowSpec): string =>
  element(
    "filter",
    { id, x: "-50%", y: "-50%", width: "200%", height: "200%" },
    element("feDropShadow", {
      dx: shadow.offsetX,
      dy: shadow.offsetY,
      stdDeviation: shadow.blur / 2,
      "flood-color": shadow.color,
    })
  );

const layerTransform = (layer: Layer): string => {
  const parts: string[] = [];
  if (layer.x || layer.y) {
    parts.push(`translate(${svgNumber(layer.x)} ${svgNumber(layer.y)})`);
  }
  if (layer.rotation) {
    parts.push(`rotate(${svgNumber(layer.rotation)})`);
  }
  // Konva draws text unscaled (scale is folded into width and font size)
  const sx = layer.type === "text" ? 1 : layer.scaleX || 1;
  const sy = layer.type === "text" ? 1 : layer.scaleY || 1;
  if (sx !== 1 || sy !== 1) {
    parts.push(`scale(${svgNumber(sx)} ${svgNumber(sy)})`);
  }
  return parts.join(" ");
};

/** The inner markup of one layer, or "" when it draws nothing. */
const layerContent = (
  layer: Layer,
  options: SvgBuildOptions,
  filterRef: string | undefined
): string => {
  if (layer.type === "shape") {
    return shapeElement(layer);
  }
  if (layer.type === "text") {
    const { bg, body } = textBody(layer, options.measureText(layer));
    // The background has no shadow on canvas, only the glyphs
    return bg + (filterRef ? element("g", { filter: filterRef }, body) : body);
  }
  if (layer.type === "group") {
    return "";
  }
  const href = options.bitmaps.get(layer.id);
  if (!href) {
    return "";
  }
  return element("image", {
    "xlink:href": href,
    width: layer.width,
    height: layer.height,
    preserveAspectRatio: "none",
    filter: filterRef,
  });
};

/** A complete SVG document of the page, as the canvas shows it. */
export const buildSvg = (
  layers: readonly Layer[],
  width: number,
  height: number,
  options: SvgBuildOptions
): string => {
  const defs: string[] = [];
  const body: string[] = [];
  for (const layer of getExportLayers(layers, options)) {
    const shadow =
      layer.type === "text" || layer.type === "image"
        ? getImageShadow(layer)
        : null;
    let filterRef: string | undefined;
    if (shadow) {
      const id = `shadow-${defs.length + 1}`;
      defs.push(shadowFilter(id, shadow));
      filterRef = `url(#${id})`;
    }
    const content = layerContent(layer, options, filterRef);
    if (content) {
      body.push(
        element(
          "g",
          {
            transform: layerTransform(layer),
            opacity: layer.opacity !== 1 && layer.opacity,
          },
          content
        )
      );
    }
  }
  const defsMarkup = defs.length > 0 ? `<defs>${defs.join("")}</defs>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>\n${element(
    "svg",
    {
      xmlns: SVG_NS,
      "xmlns:xlink": XLINK_NS,
      width: options.outputSize?.width ?? width,
      height: options.outputSize?.height ?? height,
      viewBox: `0 0 ${svgNumber(width)} ${svgNumber(height)}`,
    },
    defsMarkup + body.join("")
  )}\n`;
};
