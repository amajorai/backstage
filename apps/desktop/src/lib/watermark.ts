/**
 * The free-version watermark: a small badge with the Backstage logo and
 * "Made with Backstage" in the bottom-right corner of every exported file.
 * Everything in the app is free; a license only removes this badge.
 *
 * One layout feeds every exporter: raster images, PDF pages, animated
 * GIF and MP4 frames, video editor frames (canvas) and SVG (markup).
 */

import {
  type MarkCut,
  markCutFor,
  markSvgTransform,
  traceMark,
} from "@/lib/watermark-mark";

export const WATERMARK_TEXT = "Made with Backstage";

const PILL_COLOR = "rgba(17, 17, 17, 0.62)";
/** The logo and the words share one colour, like the logo everywhere else. */
const INK_COLOR = "rgba(255, 255, 255, 0.95)";
const FONT_FAMILY =
  'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const FONT_WEIGHT = 600;

/** Font size as a share of the shorter side, clamped to stay legible. */
const FONT_SHARE = 0.026;
const MIN_FONT_PX = 9;
const MAX_FONT_PX = 72;
/** Height of the logo as a share of the font size, a little above the caps. */
const MARK_SHARE = 1.2;
/** Rough width of one character as a share of the font size (SVG has no measure). */
const CHAR_WIDTH_SHARE = 0.56;

export interface WatermarkLayout {
  fontSize: number;
  font: string;
  /** The pill, in the coordinates of the drawing surface. */
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  /** The Backstage logo: its cut, the top-left of its ink and its size. */
  mark: MarkCut;
  markX: number;
  markY: number;
  markWidth: number;
  markHeight: number;
  /** Left edge and vertical middle of the text. */
  textX: number;
  textY: number;
}

export const watermarkFontSize = (width: number, height: number): number => {
  const short = Math.max(1, Math.min(width, height));
  return Math.round(
    Math.min(MAX_FONT_PX, Math.max(MIN_FONT_PX, short * FONT_SHARE))
  );
};

export const watermarkFont = (fontSize: number): string =>
  `${FONT_WEIGHT} ${fontSize}px ${FONT_FAMILY}`;

/**
 * Where the badge goes on a surface of `width` by `height`. `textWidth` is
 * the measured width of WATERMARK_TEXT at the returned font size; without
 * one it is estimated.
 */
export const watermarkLayout = (
  width: number,
  height: number,
  measureText?: (font: string) => number
): WatermarkLayout => {
  const fontSize = watermarkFontSize(width, height);
  const font = watermarkFont(fontSize);
  const textWidth =
    measureText?.(font) ?? WATERMARK_TEXT.length * fontSize * CHAR_WIDTH_SHARE;
  const padX = Math.round(fontSize * 0.75);
  const padY = Math.round(fontSize * 0.45);
  const markHeight = fontSize * MARK_SHARE;
  const mark = markCutFor(markHeight);
  const markWidth = (markHeight * mark.width) / mark.height;
  const gap = Math.round(fontSize * 0.45);
  const margin = Math.round(fontSize * 0.9);
  const pillWidth = Math.ceil(padX * 2 + markWidth + gap + textWidth);
  const pillHeight = Math.ceil(fontSize + padY * 2);
  const x = Math.max(0, width - margin - pillWidth);
  const y = Math.max(0, height - margin - pillHeight);
  return {
    fontSize,
    font,
    x,
    y,
    width: pillWidth,
    height: pillHeight,
    radius: pillHeight / 2,
    mark,
    markX: x + padX,
    markY: y + (pillHeight - markHeight) / 2,
    markWidth,
    markHeight,
    textX: x + padX + markWidth + gap,
    textY: y + pillHeight / 2,
  };
};

type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** A rounded rectangle path with arcTo, which every 2D context has. */
const roundedRectPath = (ctx: Context2D, l: WatermarkLayout): void => {
  const { x, y, width, height } = l;
  const r = Math.min(l.radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.arcTo(x + width, y, x + width, y + r, r);
  ctx.lineTo(x + width, y + height - r);
  ctx.arcTo(x + width, y + height, x + width - r, y + height, r);
  ctx.lineTo(x + r, y + height);
  ctx.arcTo(x, y + height, x, y + height - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
};

/**
 * Draws the badge on top of whatever the context holds, at the full size of
 * its canvas and regardless of the current transform.
 */
export const drawWatermark = (ctx: Context2D): void => {
  const { width, height } = ctx.canvas;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.filter = "none";
  ctx.shadowColor = "rgba(0, 0, 0, 0)";
  const layout = watermarkLayout(width, height, (font) => {
    ctx.font = font;
    return ctx.measureText(WATERMARK_TEXT).width;
  });
  roundedRectPath(ctx, layout);
  ctx.fillStyle = PILL_COLOR;
  ctx.fill();
  traceMark(ctx, layout.mark, layout.markX, layout.markY, layout.markHeight);
  ctx.fillStyle = INK_COLOR;
  ctx.fill();
  ctx.font = layout.font;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = INK_COLOR;
  ctx.fillText(WATERMARK_TEXT, layout.textX, layout.textY);
  ctx.restore();
};

/** Draws the badge on a canvas; does nothing when it has no 2D context. */
export const watermarkCanvas = (
  canvas: HTMLCanvasElement | OffscreenCanvas
): void => {
  const ctx = canvas.getContext("2d") as Context2D | null;
  if (ctx) {
    drawWatermark(ctx);
  }
};

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** The badge as SVG markup for a document whose view box is `width` by `height`. */
export const watermarkSvgMarkup = (width: number, height: number): string => {
  const l = watermarkLayout(width, height);
  return [
    '<g data-backstage-watermark="true">',
    `<rect x="${round2(l.x)}" y="${round2(l.y)}" width="${round2(l.width)}" height="${round2(l.height)}" rx="${round2(l.radius)}" fill="${PILL_COLOR}"/>`,
    `<path d="${l.mark.d}" transform="${markSvgTransform(l.mark, l.markX, l.markY, l.markHeight)}" fill="${INK_COLOR}"/>`,
    `<text x="${round2(l.textX)}" y="${round2(l.textY)}" dominant-baseline="central" font-family='${FONT_FAMILY}' font-size="${l.fontSize}" font-weight="${FONT_WEIGHT}" fill="${INK_COLOR}">${WATERMARK_TEXT}</text>`,
    "</g>",
  ].join("");
};

/** Adds the badge as the last (topmost) element of an SVG document. */
export const watermarkSvg = (
  svg: string,
  width: number,
  height: number
): string => {
  const end = svg.lastIndexOf("</svg>");
  if (end < 0) {
    return svg;
  }
  return `${svg.slice(0, end)}${watermarkSvgMarkup(width, height)}${svg.slice(end)}`;
};
