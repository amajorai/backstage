/**
 * Which layers an export draws, and the font strings it must load first.
 * Shared by the raster exporter (canvas-renderer.ts) and the SVG writer
 * (svg-export.ts).
 */
import { buildParentMap, getAncestors } from "@/lib/layer-stack";
import type { Layer, TextLayer } from "@/stores/use-editor-store";

export interface ExportLayerOptions {
  /** Leave out the page's Background rect (PNG, WebP and SVG with alpha). */
  transparentBackground?: boolean;
}

/**
 * The page's own Background rect, as created by addPage/reset and resized by
 * setCanvasSize: a rect shape named "Background" at (0, 0). A photo the user
 * set as background is not one, so it stays in a transparent export.
 */
export const isPageBackgroundLayer = (layer: Layer): boolean =>
  layer.type === "shape" &&
  layer.shapeType === "rect" &&
  layer.name === "Background" &&
  layer.x === 0 &&
  layer.y === 0;

/**
 * Layers drawn by an export, bottom to top: visible, not inside a hidden group
 * at any depth (the canvas hides those too, B36), and without the Background rect
 * when the background is transparent (B38). Group headers draw nothing.
 */
export const getExportLayers = (
  layers: readonly Layer[],
  options: ExportLayerOptions = {}
): Layer[] => {
  const hiddenGroupIds = new Set(
    layers.filter((l) => l.type === "group" && !l.visible).map((l) => l.id)
  );
  const parents = buildParentMap(layers);
  return layers.filter(
    (l) =>
      l.visible &&
      l.type !== "group" &&
      !getAncestors(parents, l.id).some((id) => hiddenGroupIds.has(id)) &&
      !(options.transparentBackground && isPageBackgroundLayer(l))
  );
};

/** Konva's normalizeFontFamily: quote family names that contain spaces. */
export const normalizeFontFamily = (fontFamily: string): string =>
  fontFamily
    .split(",")
    .map((part) => {
      const family = part.trim();
      const hasQuotes = family.includes('"') || family.includes("'");
      return family.includes(" ") && !hasQuotes ? `"${family}"` : family;
    })
    .join(", ");

const DEFAULT_FONT_FAMILY = "Arial";

/** The CSS font Konva's Text node sets on the context (_getContextFont). */
export const konvaFontString = (
  layer: Pick<TextLayer, "fontStyle" | "fontSize" | "fontFamily">
): string =>
  `${layer.fontStyle || "normal"} normal ${layer.fontSize}px ${normalizeFontFamily(
    layer.fontFamily || DEFAULT_FONT_FAMILY
  )}`;

/** One font string per distinct text font used by the given layers. */
export const fontLoadStrings = (layers: readonly Layer[]): string[] => {
  const fonts = new Set<string>();
  for (const layer of layers) {
    if (layer.type === "text" && layer.text.trim() !== "") {
      fonts.add(konvaFontString(layer));
    }
  }
  return [...fonts];
};
