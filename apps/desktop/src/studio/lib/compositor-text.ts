// Titles: the text items of the overlay tracks, laid out by
// `title-layout.ts` and drawn with their backdrop, background plate, accent
// bar, outline, shadow and animation. The preview and the export both draw
// through `drawTitles` (from `drawPlannedFrame`), so they always match.

import { roundedRectPath } from "@/studio/lib/canvas-path";
import type { Canvas2D, FrameLayout } from "@/studio/lib/compositor-types";
import type { ItemFrame } from "@/studio/lib/editing/frame";
import {
  layoutTitle,
  type MeasureText,
  type TitleLayout,
  type TitleLine,
} from "@/studio/lib/title-layout";
import type { TextItem } from "@/studio/types";

type LetterSpacingContext = Canvas2D & { letterSpacing?: string };

/** Sets the letter spacing where the canvas supports it (Chromium does). */
const setLetterSpacing = (ctx: Canvas2D, px: number): void => {
  const target = ctx as LetterSpacingContext;
  if ("letterSpacing" in target) {
    target.letterSpacing = `${px}px`;
  }
};

const measureWith =
  (ctx: Canvas2D): MeasureText =>
  (text, font, letterSpacingPx) => {
    ctx.font = font;
    setLetterSpacing(ctx, letterSpacingPx);
    return ctx.measureText(text).width;
  };

const TEXT_ALIGN: Record<TitleLayout["align"], CanvasTextAlign> = {
  left: "left",
  center: "center",
  right: "right",
};

const drawLine = (
  ctx: Canvas2D,
  item: TextItem,
  line: TitleLine,
  layout: TitleLayout
): void => {
  if (!line.visibleText) {
    return;
  }
  const style = item.text;
  ctx.save();
  ctx.font = line.font;
  setLetterSpacing(ctx, line.letterSpacingPx);
  ctx.textAlign = TEXT_ALIGN[layout.align];
  ctx.textBaseline = "middle";
  if (style.shadow) {
    ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
    ctx.shadowBlur = line.fontSize * 0.25;
    ctx.shadowOffsetY = line.fontSize * 0.06;
  }
  if (style.strokeWidth > 0) {
    ctx.strokeStyle = style.strokeColor;
    ctx.lineWidth = style.strokeWidth * line.fontSize * 2;
    ctx.lineJoin = "round";
    ctx.miterLimit = 2;
    ctx.strokeText(line.visibleText, line.x, line.y);
    // The fill sits on the outline; its own shadow would darken the outline.
    ctx.shadowColor = "transparent";
  }
  ctx.fillStyle = line.color;
  ctx.fillText(line.visibleText, line.x, line.y);
  ctx.restore();
};

/** Draws one title as laid out, over the whole output. */
export const drawTitle = (
  ctx: Canvas2D,
  item: TextItem,
  layout: TitleLayout,
  output: Pick<FrameLayout, "outputWidth" | "outputHeight">
): void => {
  if (layout.alpha <= 0.001) {
    return;
  }
  ctx.save();
  ctx.globalAlpha *= layout.alpha;
  if (layout.backdrop && layout.backdrop.opacity > 0) {
    ctx.save();
    ctx.globalAlpha *= layout.backdrop.opacity;
    ctx.fillStyle = layout.backdrop.color;
    ctx.fillRect(0, 0, output.outputWidth, output.outputHeight);
    ctx.restore();
  }
  const { box, motion } = layout;
  const centreX = box.x + box.width / 2;
  const centreY = box.y + box.height / 2;
  ctx.translate(centreX + motion.offsetX, centreY + motion.offsetY);
  if (layout.rotation) {
    ctx.rotate((layout.rotation * Math.PI) / 180);
  }
  ctx.scale(motion.scale, motion.scale);
  ctx.translate(-centreX, -centreY);
  if (layout.background && layout.background.opacity > 0) {
    ctx.save();
    ctx.globalAlpha *= layout.background.opacity;
    ctx.fillStyle = layout.background.color;
    roundedRectPath(ctx, layout.background.rect, layout.background.radius);
    ctx.fill();
    ctx.restore();
  }
  if (layout.accent) {
    ctx.fillStyle = layout.accent.color;
    roundedRectPath(ctx, layout.accent.rect, layout.accent.rect.width / 2);
    ctx.fill();
  }
  for (const line of layout.lines) {
    drawLine(ctx, item, line, layout);
  }
  ctx.restore();
};

/** Draws the text items among `overlays` (bottom first), over the whole output. */
export const drawTitles = (
  ctx: Canvas2D,
  output: Pick<FrameLayout, "outputWidth" | "outputHeight">,
  overlays: readonly ItemFrame[]
): void => {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  for (const frame of overlays) {
    if (frame.item.type !== "text" || !frame.item.text.content.trim()) {
      continue;
    }
    const layout = layoutTitle(
      frame.item,
      output.outputWidth,
      output.outputHeight,
      measureWith(ctx),
      frame.enter,
      frame.exit
    );
    drawTitle(ctx, frame.item, layout, output);
  }
  ctx.restore();
};

/** Draws a title fully shown (no animation), as a preset's preview does. */
export const drawTitleStill = (
  ctx: Canvas2D,
  item: TextItem,
  output: Pick<FrameLayout, "outputWidth" | "outputHeight">
): void => {
  const layout = layoutTitle(
    item,
    output.outputWidth,
    output.outputHeight,
    measureWith(ctx)
  );
  ctx.save();
  drawTitle(ctx, item, layout, output);
  ctx.restore();
};
