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
 * they stay vector too.
 *
 * The markup is SVG 1.1, so print tools and SVG libraries read it as browsers
 * do: colours as hex plus fill-, stroke- and flood-opacity (lib/svg-paint.ts),
 * shadows and glows from SVG 1.1 filter primitives (lib/svg-shadow.ts).
 *
 * buildSvg is pure: bitmaps and text measuring come in through options.
 */
import { getExportLayers, normalizeFontFamily } from "@/lib/export-layers";
import { getImageShadow, type ShadowSpec } from "@/lib/image-layer-composite";
import {
  type Point,
  regularPolygonPoints,
  starShapePoints,
} from "@/lib/layer-geometry";
import { svgPaintAttrs } from "@/lib/svg-paint";
import {
  type Box,
  layerScale,
  localShadow,
  shadowRegion,
} from "@/lib/svg-shadow";
import {
  layoutText,
  type MeasureText,
  type TextLayout,
} from "@/lib/text-layout";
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
    ? {
        ...svgPaintAttrs("stroke", layer.stroke),
        "stroke-width": layer.strokeWidth,
      }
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
  const paint = { ...svgPaintAttrs("fill", layer.fill), ...strokeAttrs(layer) };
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
    // Unquoted, a name with a part like "2P" is no CSS font name
    "font-family": normalizeFontFamily(layer.fontFamily || "Arial"),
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

/** A box around the glyphs, with a font size of room for overhangs. */
const textBounds = (layer: TextLayer, layout: TextLayout): Box => {
  const margin = layer.fontSize + (layer.strokeWidth || 0);
  const left = Math.min(0, ...layout.lines.map((l) => l.left));
  const right = Math.max(
    layer.width ?? 0,
    ...layout.lines.map((l) => l.left + l.width)
  );
  const bottom = layout.lines.at(-1)?.baseline ?? 0;
  return {
    x: left - margin,
    y: -margin,
    width: right - left + 2 * margin,
    height: bottom + 2 * margin,
  };
};

/** The background box and, apart, the text lines with their decorations. */
const textParts = (
  layer: TextLayer,
  measure: MeasureText
): { bg: string; body: string; bounds: Box } => {
  const layout = layoutText(layer, measure);
  const bg = layout.background
    ? rectElement(
        layout.background.width,
        layout.background.height,
        layout.background.radius,
        {
          x: layout.background.x,
          y: layout.background.y,
          ...svgPaintAttrs("fill", layout.background.color),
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
      ...svgPaintAttrs("fill", layer.fill),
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
          ...svgPaintAttrs("stroke", layer.fill),
          "stroke-width": layout.decorationWidth,
        })
      );
    }
  }
  return { bg, body: text + lines.join(""), bounds: textBounds(layer, layout) };
};

/**
 * A canvas shadow from SVG 1.1 filter primitives (feDropShadow is SVG 2 and
 * many SVG 1.1 tools skip it): blur the alpha, move it, colour it, put the
 * drawing on top. sRGB blending, as the canvas blends.
 */
const shadowFilter = (
  id: string,
  shadow: ShadowSpec,
  layer: Layer,
  bounds: Box
): string => {
  const local = localShadow(shadow, layer);
  const blurred = local.sigmaX > 0 || local.sigmaY > 0;
  const deviation =
    local.sigmaX === local.sigmaY
      ? svgNumber(local.sigmaX)
      : `${svgNumber(local.sigmaX)} ${svgNumber(local.sigmaY)}`;
  return element(
    "filter",
    {
      id,
      filterUnits: "userSpaceOnUse",
      ...shadowRegion(bounds, local),
      "color-interpolation-filters": "sRGB",
    },
    (blurred
      ? element("feGaussianBlur", {
          in: "SourceAlpha",
          stdDeviation: deviation,
          result: "blur",
        })
      : "") +
      element("feOffset", {
        in: blurred ? "blur" : "SourceAlpha",
        dx: local.dx,
        dy: local.dy,
        result: "offset",
      }) +
      element("feFlood", svgPaintAttrs("flood", shadow.color)) +
      element("feComposite", {
        in2: "offset",
        operator: "in",
        result: "shadow",
      }) +
      element(
        "feMerge",
        {},
        element("feMergeNode", { in: "shadow" }) +
          element("feMergeNode", { in: "SourceGraphic" })
      )
  );
};

const layerTransform = (layer: Layer): string => {
  const parts: string[] = [];
  if (layer.x || layer.y) {
    parts.push(`translate(${svgNumber(layer.x)} ${svgNumber(layer.y)})`);
  }
  if (layer.rotation) {
    parts.push(`rotate(${svgNumber(layer.rotation)})`);
  }
  const { sx, sy } = layerScale(layer);
  if (sx !== 1 || sy !== 1) {
    parts.push(`scale(${svgNumber(sx)} ${svgNumber(sy)})`);
  }
  return parts.join(" ");
};

/** The layer's opacity attribute value, or undefined when opaque. */
const opacityOf = (layer: Layer): number | undefined =>
  layer.opacity !== 1 ? layer.opacity : undefined;

/** The markup in a `<g>` with these attributes, or as is when all are empty. */
const group = (values: Attrs, markup: string): string =>
  attrs(values) ? element("g", values, markup) : markup;

/**
 * The markup of one layer inside its transform, or "" when it draws nothing.
 * `addFilter` registers a shadow filter for a box and returns its url().
 */
const layerContent = (
  layer: Layer,
  options: SvgBuildOptions,
  addFilter: (bounds: Box) => string | undefined
): string => {
  if (layer.type === "shape") {
    return shapeElement(layer);
  }
  if (layer.type === "text") {
    const { bg, body, bounds } = textParts(layer, options.measureText(layer));
    // Konva draws the background and the text as two nodes, each at the
    // layer's opacity, and only the glyphs cast the shadow
    const opacity = opacityOf(layer);
    return (
      (bg ? group({ opacity }, bg) : "") +
      group({ filter: addFilter(bounds), opacity }, body)
    );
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
    filter: addFilter({ x: 0, y: 0, width: layer.width, height: layer.height }),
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
    const addFilter = (bounds: Box): string | undefined => {
      if (!shadow) {
        return undefined;
      }
      const id = `shadow-${defs.length + 1}`;
      defs.push(shadowFilter(id, shadow, layer, bounds));
      return `url(#${id})`;
    };
    const content = layerContent(layer, options, addFilter);
    if (content) {
      // Text sets its opacity per node (layerContent)
      const opacity = layer.type === "text" ? undefined : opacityOf(layer);
      body.push(group({ transform: layerTransform(layer), opacity }, content));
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
