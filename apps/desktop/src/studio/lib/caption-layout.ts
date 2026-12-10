// Where each word of a caption line sits at one moment, and how far along
// its entrance it is. Pure (the text is measured through a callback), so the
// preview, the export and the style swatches all lay words out the same way.
//
// Line breaks come from the whole line, so they never change while a line
// plays; within a line the visible words are centred, so a "build" reveal
// grows from the middle and a bigger spoken word pushes its neighbours.

import type { CaptionCue, CaptionWord } from "@/studio/ai/captions";
import type { Rect } from "@/studio/lib/compositor-types";
import { clamp } from "@/studio/lib/math";
import type { CaptionSettings } from "@/studio/types";

/** The caption line on screen and the moment to draw it at (output ms). */
export interface CaptionFrame {
  cue: CaptionCue;
  timeMs: number;
}

export type WordState = "spoken" | "active" | "upcoming";

export interface PlacedWord {
  /** Text as drawn (upper case when the style asks for it). */
  text: string;
  /** Centre of the word, in output pixels. */
  centerX: number;
  centerY: number;
  /** Width at scale 1. */
  width: number;
  /** Size against the other words: the style's active scale for the spoken word, else 1. */
  scale: number;
  state: WordState;
  /** Entrance progress, 0 (just started) to 1 (done). */
  progress: number;
}

export interface CaptionLayout {
  fontSize: number;
  words: PlacedWord[];
  /** The plate behind the visible words, or null when the style has none. */
  plate: Rect | null;
  plateRadius: number;
}

export type CaptionLayoutStyle = Pick<
  CaptionSettings,
  | "position"
  | "size"
  | "reveal"
  | "entrance"
  | "entranceMs"
  | "activeScale"
  | "uppercase"
  | "plateOpacity"
>;

const MAX_WIDTH = 0.88;
const MARGIN = 0.06;
const LINE_HEIGHT = 1.25;
const PAD_X = 0.55;
const PAD_Y = 0.3;

/** Font size in pixels for an output size (the same rule as before styles). */
export const captionFontSize = (
  size: number,
  width: number,
  height: number
): number => Math.max(8, clamp(size, 0.02, 0.12) * Math.min(width, height));

/** Index of the word being said: the last one that has started (0 before any). */
export const activeWordIndex = (
  words: readonly CaptionWord[],
  timeMs: number
): number => {
  let active = 0;
  for (const [index, word] of words.entries()) {
    if (word.start <= timeMs) {
      active = index;
    }
  }
  return active;
};

const progressOf = (
  since: number,
  timeMs: number,
  style: CaptionLayoutStyle
) =>
  style.entrance === "none"
    ? 1
    : clamp((timeMs - since) / Math.max(1, style.entranceMs), 0, 1);

/** Groups word indices into lines no wider than `maxWidth` (greedy). */
export const wrapWords = (
  widths: readonly number[],
  space: number,
  maxWidth: number
): number[][] => {
  const lines: number[][] = [];
  let line: number[] = [];
  let lineWidth = 0;
  for (const [index, width] of widths.entries()) {
    const candidate = line.length === 0 ? width : lineWidth + space + width;
    if (line.length > 0 && candidate > maxWidth) {
      lines.push(line);
      line = [index];
      lineWidth = width;
    } else {
      line.push(index);
      lineWidth = candidate;
    }
  }
  if (line.length > 0) {
    lines.push(line);
  }
  return lines;
};

/**
 * The words to draw at `frame.timeMs` for an output of `width` by `height`,
 * with `measure` giving a text's width at the caption font. Empty when the
 * line has no words.
 */
export const layoutCaption = (
  frame: CaptionFrame,
  style: CaptionLayoutStyle,
  width: number,
  height: number,
  measure: (text: string) => number
): CaptionLayout => {
  const fontSize = captionFontSize(style.size, width, height);
  const plateRadius = fontSize * 0.35;
  const { cue, timeMs } = frame;
  if (cue.words.length === 0) {
    return { fontSize, words: [], plate: null, plateRadius };
  }
  const active = activeWordIndex(cue.words, timeMs);
  const texts = cue.words.map((word) =>
    style.uppercase ? word.text.toLocaleUpperCase() : word.text
  );
  const widths = texts.map(measure);
  const space = measure(" ");
  const padX = fontSize * PAD_X;
  const padY = fontSize * PAD_Y;
  const lineHeight = fontSize * LINE_HEIGHT;

  // "word" shows the spoken word alone; the others lay out the whole line.
  const lines =
    style.reveal === "word"
      ? [[active]]
      : wrapWords(widths, space, width * MAX_WIDTH - padX * 2);
  const blockHeight = lines.length * lineHeight + padY * 2;
  const margin = Math.min(width, height) * MARGIN;
  let top = height - margin - blockHeight;
  if (style.position === "top") {
    top = margin;
  } else if (style.position === "middle") {
    top = (height - blockHeight) / 2;
  }

  const visible = (index: number) => style.reveal === "line" || index <= active;
  const scaleOf = (index: number) => (index === active ? style.activeScale : 1);

  const placed: PlacedWord[] = [];
  for (const [lineIndex, line] of lines.entries()) {
    const shown = line.filter(visible);
    if (shown.length === 0) {
      continue;
    }
    const total =
      shown.reduce((sum, index) => sum + widths[index] * scaleOf(index), 0) +
      space * (shown.length - 1);
    let x = (width - total) / 2;
    const centerY = top + padY + lineHeight * (lineIndex + 0.5);
    for (const index of shown) {
      const scaled = widths[index] * scaleOf(index);
      let state: WordState = "upcoming";
      if (index === active) {
        state = "active";
      } else if (index < active) {
        state = "spoken";
      }
      placed.push({
        text: texts[index],
        centerX: x + scaled / 2,
        centerY,
        width: widths[index],
        scale: scaleOf(index),
        state,
        progress: progressOf(
          style.reveal === "line" ? cue.start : cue.words[index].start,
          timeMs,
          style
        ),
      });
      x += scaled + space;
    }
  }

  return {
    fontSize,
    words: placed,
    plate:
      style.plateOpacity > 0 ? plateAround(placed, fontSize, padX, padY) : null,
    plateRadius,
  };
};

/** The smallest box holding the visible words, with the plate's padding. */
const plateAround = (
  words: readonly PlacedWord[],
  fontSize: number,
  padX: number,
  padY: number
): Rect | null => {
  if (words.length === 0) {
    return null;
  }
  const half = (fontSize * LINE_HEIGHT) / 2;
  const left = Math.min(
    ...words.map((w) => w.centerX - (w.width * w.scale) / 2)
  );
  const right = Math.max(
    ...words.map((w) => w.centerX + (w.width * w.scale) / 2)
  );
  const top = Math.min(...words.map((w) => w.centerY - half));
  const bottom = Math.max(...words.map((w) => w.centerY + half));
  return {
    x: left - padX,
    y: top - padY,
    width: right - left + padX * 2,
    height: bottom - top + padY * 2,
  };
};
