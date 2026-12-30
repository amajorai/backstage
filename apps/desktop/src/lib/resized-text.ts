// What a resize with the handles does to a text layer: it never stretches the
// letters, it changes the size of the text or the width it wraps at.
import { DEFAULT_TEXT_WIDTH, minTextBoxWidth } from "@/lib/layer-geometry";
import type { TextLayer } from "@/stores/use-editor-store";

/** Scales closer than this are the same. */
const SCALE_EPSILON = 0.001;
/** A corner handle keeps both scales within this of each other. */
const CORNER_EPSILON = 0.02;

export const isUnscaled = (scale: number): boolean =>
  Math.abs(scale - 1) < SCALE_EPSILON;

/** A corner drag scales the text and its box, a side drag only the box. */
export function resizedText(
  layer: Pick<TextLayer, "fontSize" | "width">,
  scaleX: number,
  scaleY: number
): Partial<TextLayer> {
  if (isUnscaled(scaleX)) {
    return {};
  }
  const isCorner = Math.abs(scaleX - scaleY) < CORNER_EPSILON;
  const fontSize = isCorner ? layer.fontSize * scaleX : layer.fontSize;
  const width = Math.max(
    minTextBoxWidth(fontSize),
    Math.round((layer.width ?? DEFAULT_TEXT_WIDTH) * scaleX)
  );
  return isCorner
    ? { fontSize: Math.max(1, Math.round(fontSize)), width }
    : { width };
}
