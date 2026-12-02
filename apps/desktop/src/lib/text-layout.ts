/**
 * Text layout of a text layer as Konva's Text node draws it (wrap "word",
 * alphabetic baseline, align inside the box), shared by the raster exporter
 * (canvas-renderer.ts) and the SVG writer (svg-export.ts) so both put every
 * line, underline and background box where the canvas does.
 *
 * Measuring is injected: the caller sets the font (and letter spacing) on a
 * 2D context and passes its measureText, so this module stays pure.
 */
import { DEFAULT_TEXT_WIDTH } from "@/lib/layer-geometry";
import type { TextLayer } from "@/stores/use-editor-store";

export interface MeasuredText {
  width: number;
  /** Font ascent above the alphabetic baseline (px). */
  ascent: number;
  /** Font descent below the alphabetic baseline (px). */
  descent: number;
}

export type MeasureText = (text: string) => MeasuredText;

export interface TextLine {
  text: string;
  /** Left edge of the glyphs for the line's alignment. */
  left: number;
  /** Alphabetic baseline of the line. */
  baseline: number;
  width: number;
}

export interface TextBackground {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  color: string;
}

export interface TextLayout {
  lines: TextLine[];
  /** x passed to fillText for the alignment (0, box centre or box right). */
  anchorX: number;
  /** Underline sits this far below, strike-through this far above the baseline. */
  decorationOffset: number;
  decorationWidth: number;
  background: TextBackground | null;
}

const DEFAULT_BACKGROUND_PADDING = 4;
/** rgba(...) / hsla(...) with alpha 0. */
const ZERO_ALPHA_COLOR = /,\s*0\)$/;
/** Konva draws underline and strike-through with this fraction of fontSize. */
const DECORATION_WIDTH_RATIO = 1 / 15;

export const applyTextTransform = (
  text: string,
  transform: TextLayer["textTransform"]
): string => {
  if (transform === "uppercase") {
    return text.toUpperCase();
  }
  if (transform === "lowercase") {
    return text.toLowerCase();
  }
  if (transform === "capitalize") {
    return text.replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return text;
};

/** A background colour that draws something (not empty, not fully transparent). */
export const hasVisibleTextBackground = (color: string | undefined): boolean =>
  !!color &&
  color.trim() !== "" &&
  color !== "#00000000" &&
  !ZERO_ALPHA_COLOR.test(color);

/** Cut a word wider than maxWidth into the longest runs that fit. */
const breakLongWord = (
  word: string,
  maxWidth: number,
  measure: MeasureText,
  out: string[]
): string => {
  let current = word;
  while (current.length > 1 && measure(current).width > maxWidth) {
    let cut = current.length - 1;
    while (cut > 1 && measure(current.slice(0, cut)).width > maxWidth) {
      cut--;
    }
    out.push(current.slice(0, cut));
    current = current.slice(cut);
  }
  return current;
};

/**
 * Wrap like Konva's wrap "word": break at spaces, and break a lone word wider
 * than the box by characters (B34). No maxWidth keeps the paragraphs as is.
 */
export const wordWrapLines = (
  text: string,
  maxWidth: number | undefined,
  measure: MeasureText
): string[] => {
  const paragraphs = text.split("\n");
  if (!maxWidth) {
    return paragraphs;
  }
  const result: string[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph === "") {
      result.push("");
      continue;
    }
    let current = "";
    for (const word of paragraph.split(" ")) {
      const test = current ? `${current} ${word}` : word;
      if (measure(test).width > maxWidth && current) {
        result.push(current);
        current = word;
      } else {
        current = test;
      }
      current = breakLongWord(current, maxWidth, measure, result);
    }
    result.push(current);
  }
  return result;
};

/** Every line, the decoration geometry and the background box of a text layer. */
export const layoutText = (
  layer: TextLayer,
  measure: MeasureText
): TextLayout => {
  const display = applyTextTransform(layer.text, layer.textTransform);
  const boxWidth = layer.width ?? DEFAULT_TEXT_WIDTH;
  const lineHeightPx = layer.fontSize * (layer.lineHeight ?? 1);
  // Konva 10 puts each line's alphabetic baseline at the middle of the line
  // box, corrected by the font's ascent and descent
  const m = measure("M");
  const baselineOffset = (m.ascent - m.descent) / 2 + lineHeightPx / 2;
  let anchorX = 0;
  if (layer.align === "center") {
    anchorX = boxWidth / 2;
  } else if (layer.align === "right") {
    anchorX = boxWidth;
  }

  const texts = wordWrapLines(display, layer.width, measure);
  const lines = texts.map((text, i): TextLine => {
    const width = measure(text).width;
    let left = 0;
    if (layer.align === "center") {
      left = anchorX - width / 2;
    } else if (layer.align === "right") {
      left = anchorX - width;
    }
    return { text, left, baseline: i * lineHeightPx + baselineOffset, width };
  });

  // Konva sizes the background to the Text node's box width, not the longest
  // line (B34), padded on every side
  const pad = layer.backgroundPadding ?? DEFAULT_BACKGROUND_PADDING;
  const background = hasVisibleTextBackground(layer.backgroundColor)
    ? {
        x: -pad,
        y: -pad,
        width: boxWidth + pad * 2,
        height: lines.length * lineHeightPx + pad * 2,
        radius: layer.backgroundCornerRadius ?? 0,
        color: layer.backgroundColor ?? "",
      }
    : null;

  return {
    lines,
    anchorX,
    decorationOffset: Math.round(layer.fontSize / 4),
    decorationWidth: layer.fontSize * DECORATION_WIDTH_RATIO,
    background,
  };
};
