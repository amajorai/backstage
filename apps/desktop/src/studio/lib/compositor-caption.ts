// Captions: white text on a dark rounded plate, as wide as the text, at
// most 88% of the frame. A line too wide for that wraps once more.

import { roundedRectPath } from "@/studio/lib/canvas-path";
import type {
  Canvas2D,
  FrameLayout,
  Rect,
} from "@/studio/lib/compositor-types";
import { clamp } from "@/studio/lib/math";
import type { CaptionSettings } from "@/studio/types";

const CAPTION_MAX_WIDTH = 0.88;
const CAPTION_MARGIN = 0.06;
const CAPTION_LINE_HEIGHT = 1.25;
const WHITESPACE = /\s+/;
const CAPTION_FONT =
  'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

/** Splits caption text into lines no wider than `maxWidth` (greedy, by word). */
export const wrapCaptionText = (
  text: string,
  maxWidth: number,
  measure: (line: string) => number
): string[] => {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(WHITESPACE).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && measure(candidate) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) {
    lines.push(line);
  }
  return lines;
};

export const drawCaption = (
  ctx: Canvas2D,
  layout: FrameLayout,
  settings: CaptionSettings,
  text: string
): void => {
  const { outputWidth: width, outputHeight: height } = layout;
  const shortSide = Math.min(width, height);
  const fontSize = Math.max(8, clamp(settings.size, 0.02, 0.12) * shortSide);
  ctx.save();
  ctx.font = `700 ${fontSize}px ${CAPTION_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const paddingX = fontSize * 0.55;
  const paddingY = fontSize * 0.3;
  const lines = wrapCaptionText(
    text,
    width * CAPTION_MAX_WIDTH - paddingX * 2,
    (line) => ctx.measureText(line).width
  );
  if (lines.length === 0) {
    ctx.restore();
    return;
  }
  const lineHeight = fontSize * CAPTION_LINE_HEIGHT;
  const plateWidth =
    Math.max(...lines.map((line) => ctx.measureText(line).width)) +
    paddingX * 2;
  const plateHeight = lines.length * lineHeight + paddingY * 2;
  const margin = shortSide * CAPTION_MARGIN;
  let top = height - margin - plateHeight;
  if (settings.position === "top") {
    top = margin;
  } else if (settings.position === "middle") {
    top = (height - plateHeight) / 2;
  }
  const plate: Rect = {
    x: (width - plateWidth) / 2,
    y: top,
    width: plateWidth,
    height: plateHeight,
  };
  ctx.fillStyle = "rgba(0, 0, 0, 0.62)";
  roundedRectPath(ctx, plate, fontSize * 0.35);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  for (const [index, line] of lines.entries()) {
    ctx.fillText(line, width / 2, top + paddingY + lineHeight * (index + 0.5));
  }
  ctx.restore();
};
