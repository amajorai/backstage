// Where the lines of a title go in the output frame, and how its entry and
// exit animations move it. Pure: the compositor (`compositor-text.ts`) draws
// what this returns, and the tests check it with a fake text measure.
//
// Position: `transform.y` is the centre of the box (text plus background
// padding). `transform.x` is its anchor on the side the text is aligned to:
// the left edge of left-aligned text, the centre of centred text, the right
// edge of right-aligned text. A lower third then keeps its left edge put
// however long the name is.

import type { Rect } from "@/studio/lib/compositor-types";
import { titleCanvasFont } from "@/studio/lib/title-fonts";
import {
  DEFAULT_TRANSFORM,
  type ItemAnimation,
  type TextItem,
  type TextStyle,
} from "@/studio/types";

/** Width of the text box at most, as a fraction of the output width. */
const MAX_BOX_WIDTH = 0.9;
/** Accent bar width and its gap to the text, as fractions of the font size. */
const ACCENT_WIDTH = 0.14;
const ACCENT_GAP = 0.4;
/** How far a slide travels, as a fraction of the output's shorter side. */
const SLIDE_DISTANCE = 0.08;

/** Width of `text` drawn in a canvas `font` with extra letter spacing (px). */
export type MeasureText = (
  text: string,
  font: string,
  letterSpacingPx: number
) => number;

export interface TitleLine {
  /** The whole line, as laid out. */
  text: string;
  /** What shows now (shorter while a typewriter animation types it). */
  visibleText: string;
  /** Anchor of the line: its left, centre or right per `align`, middle in y. */
  x: number;
  y: number;
  font: string;
  fontSize: number;
  color: string;
  letterSpacingPx: number;
}

export interface TitleMotion {
  alpha: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  /** Fraction of the characters shown, 0 to 1. */
  reveal: number;
}

export interface TitleLayout {
  /** Text plus padding (and the accent bar). */
  box: Rect;
  lines: TitleLine[];
  align: TextStyle["align"];
  /** Size of the first line (px): shadow, stroke and radius follow it. */
  fontSize: number;
  background: {
    rect: Rect;
    color: string;
    opacity: number;
    radius: number;
  } | null;
  accent: { rect: Rect; color: string } | null;
  backdrop: { color: string; opacity: number } | null;
  /** Rotation around the box centre, degrees clockwise. */
  rotation: number;
  /** Transform opacity times the animation's. */
  alpha: number;
  motion: TitleMotion;
}

const easeOutCubic = (p: number): number => 1 - (1 - p) ** 3;

/** Overshoots a little past 1 before it settles (a "pop"). */
const easeOutBack = (p: number): number => {
  const c = 1.701_58;
  return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2;
};

const STILL: TitleMotion = {
  alpha: 1,
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  reveal: 1,
};

/**
 * Motion of one animation `progress` of the way in (0 hidden, 1 in place).
 * Offsets are fractions of the shorter side; `leaving` sends a slide on in
 * its direction instead of back where it came from.
 */
export const animationMotion = (
  animation: ItemAnimation | undefined,
  progress: number,
  leaving: boolean
): TitleMotion => {
  if (!animation) {
    return STILL;
  }
  const p = Math.min(1, Math.max(0, progress));
  const eased = easeOutCubic(p);
  const away = (1 - eased) * SLIDE_DISTANCE * (leaving ? -1 : 1);
  switch (animation.type) {
    case "fade":
      return { ...STILL, alpha: eased };
    case "slide-up":
      return { ...STILL, alpha: eased, offsetY: away };
    case "slide-down":
      return { ...STILL, alpha: eased, offsetY: -away };
    case "slide-left":
      return { ...STILL, alpha: eased, offsetX: away };
    case "slide-right":
      return { ...STILL, alpha: eased, offsetX: -away };
    case "zoom-in":
      return { ...STILL, alpha: eased, scale: 0.6 + 0.4 * eased };
    case "zoom-out":
      return { ...STILL, alpha: eased, scale: 1.4 - 0.4 * eased };
    case "pop":
      return {
        ...STILL,
        alpha: Math.min(1, p * 3),
        scale: Math.max(0.01, 0.55 + 0.45 * easeOutBack(p)),
      };
    case "typewriter":
      return { ...STILL, reveal: p };
    default:
      return STILL;
  }
};

/** The entry motion at `enter`, combined with the exit motion at `exit`. */
export const titleMotion = (
  item: Pick<TextItem, "animationIn" | "animationOut">,
  enter: number,
  exit: number
): TitleMotion => {
  const inMotion = animationMotion(item.animationIn, enter, false);
  const outMotion =
    exit > 0 ? animationMotion(item.animationOut, 1 - exit, true) : STILL;
  return {
    alpha: inMotion.alpha * outMotion.alpha,
    scale: inMotion.scale * outMotion.scale,
    offsetX: inMotion.offsetX + outMotion.offsetX,
    offsetY: inMotion.offsetY + outMotion.offsetY,
    reveal: Math.min(inMotion.reveal, outMotion.reveal),
  };
};

interface LineSpec {
  text: string;
  font: string;
  fontSize: number;
  color: string;
  letterSpacingPx: number;
}

/** Breaks one written line into lines no wider than `maxWidth`, at spaces. */
const wrapLine = (
  text: string,
  maxWidth: number,
  width: (text: string) => number
): string[] => {
  const words = text.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && width(candidate) > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  lines.push(current);
  return lines;
};

const lineSpecs = (
  style: TextStyle,
  baseSize: number,
  maxWidth: number,
  measure: MeasureText
): LineSpec[] => {
  const specs: LineSpec[] = [];
  const written = style.content.split("\n");
  for (const [index, line] of written.entries()) {
    const sub = index > 0 && style.subline ? style.subline : null;
    const fontSize = sub ? baseSize * sub.scale : baseSize;
    const font = titleCanvasFont(
      style,
      sub ? sub.fontWeight : style.fontWeight,
      fontSize
    );
    const letterSpacingPx = style.letterSpacing * fontSize;
    for (const text of wrapLine(line, maxWidth, (value) =>
      measure(value, font, letterSpacingPx)
    )) {
      specs.push({
        text,
        font,
        fontSize,
        color: sub ? sub.color : style.color,
        letterSpacingPx,
      });
    }
  }
  return specs;
};

/** `lines` with the first `count` characters shown in all, in order. */
const revealLines = (lines: TitleLine[], fraction: number): void => {
  if (fraction >= 1) {
    return;
  }
  const total = lines.reduce((sum, line) => sum + line.text.length, 0);
  let left = Math.floor(total * Math.max(0, fraction));
  for (const line of lines) {
    const shown = Math.min(line.text.length, left);
    line.visibleText = line.text.slice(0, shown);
    left -= shown;
  }
};

/**
 * Lays out a text item in a `width` by `height` output frame, `enter` and
 * `exit` of the way through its animations (see `ItemFrame`).
 */
export const layoutTitle = (
  item: Pick<TextItem, "text" | "transform" | "animationIn" | "animationOut">,
  width: number,
  height: number,
  measure: MeasureText,
  enter = 1,
  exit = 0
): TitleLayout => {
  const style = item.text;
  const transform = item.transform ?? DEFAULT_TRANSFORM;
  const short = Math.min(width, height);
  const fontSize = Math.max(1, style.fontSize * short * transform.scale);
  const pad = style.background ? style.background.padding * fontSize : 0;
  const accentSpace = style.accentColor
    ? fontSize * (ACCENT_WIDTH + ACCENT_GAP)
    : 0;
  const maxText = Math.max(
    fontSize,
    width * MAX_BOX_WIDTH - pad * 2 - accentSpace
  );
  const specs = lineSpecs(style, fontSize, maxText, measure);
  const widths = specs.map((spec) =>
    measure(spec.text, spec.font, spec.letterSpacingPx)
  );
  const textWidth = Math.max(0, ...widths);
  const heights = specs.map((spec) => spec.fontSize * style.lineHeight);
  const textHeight = heights.reduce((sum, value) => sum + value, 0);
  const boxWidth = textWidth + pad * 2 + accentSpace;
  const boxHeight = textHeight + pad * 2;
  const anchorX = transform.x * width;
  let boxX = anchorX - boxWidth / 2;
  if (style.align === "left") {
    boxX = anchorX;
  } else if (style.align === "right") {
    boxX = anchorX - boxWidth;
  }
  const box = {
    x: boxX,
    y: transform.y * height - boxHeight / 2,
    width: boxWidth,
    height: boxHeight,
  };
  // The accent bar sits on the start side: the right for right-aligned text.
  const accentOnRight = style.align === "right";
  const textLeft = box.x + pad + (accentOnRight ? 0 : accentSpace);
  let lineX = textLeft + textWidth / 2;
  if (style.align === "left") {
    lineX = textLeft;
  } else if (style.align === "right") {
    lineX = textLeft + textWidth;
  }
  let top = box.y + pad;
  const lines: TitleLine[] = specs.map((spec, index) => {
    const y = top + heights[index] / 2;
    top += heights[index];
    return { ...spec, visibleText: spec.text, x: lineX, y };
  });
  const motion = titleMotion(item, enter, exit);
  revealLines(lines, motion.reveal);
  const accentWidth = fontSize * ACCENT_WIDTH;
  return {
    box,
    lines,
    align: style.align,
    fontSize,
    background: style.background
      ? {
          rect: box,
          color: style.background.color,
          opacity: style.background.opacity,
          radius: style.background.radius * fontSize,
        }
      : null,
    accent: style.accentColor
      ? {
          rect: {
            x: accentOnRight
              ? box.x + box.width - pad - accentWidth
              : box.x + pad,
            y: box.y + pad,
            width: accentWidth,
            height: textHeight,
          },
          color: style.accentColor,
        }
      : null,
    backdrop: style.backdrop ?? null,
    rotation: transform.rotation,
    alpha: transform.opacity * motion.alpha,
    motion: {
      ...motion,
      offsetX: motion.offsetX * short,
      offsetY: motion.offsetY * short,
    },
  };
};
