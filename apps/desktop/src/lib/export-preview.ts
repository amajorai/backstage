/**
 * The Export dialog's preview when the file leaves out the page background:
 * the page drawn like the export (without its Background rect) at a preview
 * size, shown on a checkerboard so the transparent parts read as transparent.
 */
import { getOutputSize, type Size } from "@/lib/export-options";
import { type RenderPageOptions, renderPageForExport } from "@/lib/export-render";
import type { Layer } from "@/stores/use-editor-store";

/** Longest side of the preview image in pixels (the box is about 400 wide). */
export const PREVIEW_MAX_SIDE = 960;

/** The design size scaled down to fit PREVIEW_MAX_SIDE, never up. */
export const previewSize = (size: Size): Size =>
  getOutputSize(
    size,
    Math.min(1, PREVIEW_MAX_SIDE / Math.max(size.width, size.height, 1))
  );

/** A PNG data URL of the page without its background, at the preview size. */
export const renderTransparentPreview = async (
  layers: Layer[],
  size: Size,
  options: Pick<RenderPageOptions, "createCanvas" | "renderOptions"> = {}
): Promise<string> => {
  const canvas = await renderPageForExport({
    layers,
    sourceSize: size,
    outputSize: previewSize(size),
    format: "png",
    transparentBackground: true,
    ...options,
  });
  return canvas.toDataURL("image/png");
};

/** Checkerboard behind a transparent preview, in the theme's own colours. */
export const CHECKERBOARD_STYLE = {
  backgroundColor: "var(--background)",
  backgroundImage:
    "conic-gradient(var(--muted) 25%, transparent 0 50%, var(--muted) 0 75%, transparent 0)",
  backgroundSize: "16px 16px",
} as const;
