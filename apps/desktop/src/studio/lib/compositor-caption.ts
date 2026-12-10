// Captions: the words of the line on screen, laid out by `caption-layout.ts`
// and drawn in the caption style: plate, highlight box, outline, shadow,
// colours and each word's entrance. The preview, the export and the style
// swatches all draw through `drawCaption`, so they always match.

import { roundedRectPath } from "@/studio/lib/canvas-path";
import { captionFont } from "@/studio/lib/caption-fonts";
import {
  type CaptionFrame,
  captionFontSize,
  layoutCaption,
  type PlacedWord,
} from "@/studio/lib/caption-layout";
import type { Canvas2D, FrameLayout } from "@/studio/lib/compositor-types";
import type { CaptionSettings } from "@/studio/types";

/** Everything about how captions look (the settings minus on/off and fixes). */
export type CaptionLook = Omit<CaptionSettings, "enabled" | "wordFixes">;

/** Box around a highlighted word, as a fraction of the font size. */
const BOX_PAD_X = 0.2;
const BOX_PAD_Y = 0.08;

const easeOutCubic = (p: number) => 1 - (1 - p) ** 3;

/** Overshoots a little past 1 before it settles (a "pop"). */
const easeOutBack = (p: number) => {
  const c = 1.701_58;
  return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2;
};

interface WordMotion {
  scale: number;
  alpha: number;
  /** Downward offset as a fraction of the font size. */
  offsetY: number;
}

/** Scale, opacity and offset of a word part way through its entrance. */
export const entranceMotion = (
  entrance: CaptionSettings["entrance"],
  progress: number
): WordMotion => {
  const p = Math.min(1, Math.max(0, progress));
  switch (entrance) {
    case "pop":
      return {
        scale: 0.55 + 0.45 * easeOutBack(p),
        alpha: Math.min(1, p * 3),
        offsetY: 0,
      };
    case "bounce": {
      // Grows past full size, dips under it, then settles.
      const wobble = 0.35 * Math.sin(p * Math.PI * 2.5) * (1 - p) ** 1.5;
      return {
        scale: 1 + wobble - 0.6 * (1 - p) ** 4,
        alpha: Math.min(1, p * 4),
        offsetY: 0,
      };
    }
    case "fade":
      return { scale: 1, alpha: easeOutCubic(p), offsetY: 0 };
    case "rise":
      return {
        scale: 1,
        alpha: easeOutCubic(p),
        offsetY: 0.45 * (1 - easeOutCubic(p)),
      };
    default:
      return { scale: 1, alpha: 1, offsetY: 0 };
  }
};

const textColorOf = (settings: CaptionLook, word: PlacedWord): string => {
  if (settings.highlight === "color" && word.state === "active") {
    return settings.highlightColor;
  }
  if (
    settings.highlight === "spoken" &&
    (word.state === "active" || word.state === "spoken")
  ) {
    return settings.highlightColor;
  }
  return settings.textColor;
};

const alphaOf = (settings: CaptionLook, word: PlacedWord): number =>
  settings.reveal === "line" && word.state === "upcoming"
    ? settings.upcomingOpacity
    : 1;

const applyShadow = (
  ctx: Canvas2D,
  settings: CaptionLook,
  fontSize: number
) => {
  ctx.shadowColor = `rgba(0, 0, 0, ${0.75 * settings.shadow})`;
  ctx.shadowBlur = fontSize * 0.3 * settings.shadow;
  ctx.shadowOffsetY = fontSize * 0.08 * settings.shadow;
};

const clearShadow = (ctx: Canvas2D) => {
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
};

const drawWord = (
  ctx: Canvas2D,
  settings: CaptionLook,
  word: PlacedWord,
  fontSize: number
) => {
  const motion = entranceMotion(settings.entrance, word.progress);
  const alpha = motion.alpha * alphaOf(settings, word);
  if (alpha <= 0.001) {
    return;
  }
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(word.centerX, word.centerY + motion.offsetY * fontSize);
  const scale = Math.max(0.01, motion.scale * word.scale);
  ctx.scale(scale, scale);

  if (settings.highlight === "box" && word.state === "active") {
    ctx.fillStyle = settings.highlightColor;
    roundedRectPath(
      ctx,
      {
        x: -word.width / 2 - fontSize * BOX_PAD_X,
        y: -fontSize * (0.5 + BOX_PAD_Y),
        width: word.width + fontSize * BOX_PAD_X * 2,
        height: fontSize * (1 + BOX_PAD_Y * 2),
      },
      fontSize * 0.22
    );
    ctx.fill();
  }

  const hasStroke = settings.strokeWidth > 0;
  if (settings.shadow > 0) {
    applyShadow(ctx, settings, fontSize);
  }
  if (hasStroke) {
    ctx.strokeStyle = settings.strokeColor;
    ctx.lineWidth = settings.strokeWidth * fontSize * 2;
    ctx.lineJoin = "round";
    ctx.miterLimit = 2;
    ctx.strokeText(word.text, 0, 0);
    // The fill sits on the outline; its own shadow would darken the outline.
    clearShadow(ctx);
  }
  ctx.fillStyle = textColorOf(settings, word);
  ctx.fillText(word.text, 0, 0);
  ctx.restore();
};

/** Draws the caption of `frame` in the caption style, over the whole output. */
export const drawCaption = (
  ctx: Canvas2D,
  layout: Pick<FrameLayout, "outputWidth" | "outputHeight">,
  settings: CaptionLook,
  frame: CaptionFrame
): void => {
  const { outputWidth: width, outputHeight: height } = layout;
  ctx.save();
  // The font size depends only on the output, so it is set before measuring.
  ctx.font = captionFont(
    settings,
    captionFontSize(settings.size, width, height)
  );
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const placed = layoutCaption(
    frame,
    settings,
    width,
    height,
    (text) => ctx.measureText(text).width
  );
  if (placed.words.length === 0) {
    ctx.restore();
    return;
  }
  if (placed.plate) {
    ctx.save();
    ctx.globalAlpha *= settings.plateOpacity;
    ctx.fillStyle = settings.plateColor;
    roundedRectPath(ctx, placed.plate, placed.plateRadius);
    ctx.fill();
    ctx.restore();
  }
  for (const word of placed.words) {
    drawWord(ctx, settings, word, placed.fontSize);
  }
  ctx.restore();
};
