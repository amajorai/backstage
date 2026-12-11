// The look of a title, which a title preset carries: the text style (font,
// size, colours, background, outline, extra line style), where the title
// sits, its size and its entry and exit animations, plus the text a new
// title from the preset starts with. The words and timing of a title stay
// with the title. Pure.

import {
  isPlainObject,
  type PlainObject,
  readBoolean,
  readHexColor,
  readNumber,
  readObject,
  readOneOf,
  readString,
} from "@/lib/presets/sanitize-fields";
import {
  DEFAULT_TEXT_STYLE,
  DEFAULT_TRANSFORM,
  type ItemAnimation,
  type ItemAnimationType,
  MAX_TRANSFORM_SCALE,
  MIN_TRANSFORM_SCALE,
  type TextAlign,
  type TextItem,
  type TextStyle,
} from "@/studio/types";

/** 1: the first title presets. */
export const TITLE_STYLE_PRESET_SCHEMA_VERSION = 1;

export interface TitleStyle {
  /** The text a new title from this look starts with. */
  sample: string;
  style: Omit<TextStyle, "content">;
  /** Anchor of the title (see `title-layout.ts`), fractions of the frame. */
  x: number;
  y: number;
  /** Size relative to `style.fontSize`. */
  scale: number;
  animationIn: ItemAnimation | null;
  animationOut: ItemAnimation | null;
}

/** Limits of the title look, used by the sanitizer and the inspector. */
export const TITLE_LIMITS = {
  fontSize: { min: 0.02, max: 0.3 },
  fontWeight: { min: 100, max: 900 },
  lineHeight: { min: 0.8, max: 2.5 },
  letterSpacing: { min: -0.1, max: 0.5 },
  strokeWidth: { min: 0, max: 0.2 },
  padding: { min: 0, max: 1.5 },
  radius: { min: 0, max: 1 },
  opacity: { min: 0, max: 1 },
  sublineScale: { min: 0.3, max: 1 },
  animationMs: { min: 50, max: 3000 },
} as const;

export const TITLE_ALIGNS: readonly TextAlign[] = ["left", "center", "right"];

export const ANIMATION_TYPES: readonly ItemAnimationType[] = [
  "fade",
  "slide-up",
  "slide-down",
  "slide-left",
  "slide-right",
  "zoom-in",
  "zoom-out",
  "pop",
  "typewriter",
];

export const ANIMATION_WORDS: Record<ItemAnimationType, string> = {
  fade: "Fade",
  "slide-up": "Slide up",
  "slide-down": "Slide down",
  "slide-left": "Slide left",
  "slide-right": "Slide right",
  "zoom-in": "Zoom in",
  "zoom-out": "Zoom out",
  pop: "Pop",
  typewriter: "Typewriter",
};

const MAX_SAMPLE_LENGTH = 500;

const limited = (
  value: unknown,
  fallback: number,
  limits: { min: number; max: number }
): number => readNumber(value, fallback, limits.min, limits.max);

const readAnimation = (value: unknown): ItemAnimation | null => {
  if (!isPlainObject(value)) {
    return null;
  }
  const type = readOneOf<ItemAnimationType | "">(
    value.type,
    ANIMATION_TYPES,
    ""
  );
  if (!type) {
    return null;
  }
  return {
    type,
    durationMs: Math.round(
      limited(value.durationMs, 400, TITLE_LIMITS.animationMs)
    ),
  };
};

const readNullableColor = (value: unknown): string | null =>
  typeof value === "string" ? readHexColor(value, "") || null : null;

/** A stored text style inside the title limits; damaged fields read as defaults. */
export const sanitizeTextStyle = (raw: unknown): TextStyle => {
  const value: PlainObject = readObject(raw);
  const d = DEFAULT_TEXT_STYLE;
  const background = isPlainObject(value.background) ? value.background : null;
  const subline = isPlainObject(value.subline) ? value.subline : null;
  const backdrop = isPlainObject(value.backdrop) ? value.backdrop : null;
  const fontFamily = readString(value.fontFamily, d.fontFamily).trim();
  return {
    content: readString(value.content, d.content),
    fontFamily: fontFamily || d.fontFamily,
    fontSize: limited(value.fontSize, d.fontSize, TITLE_LIMITS.fontSize),
    fontWeight: Math.round(
      limited(value.fontWeight, d.fontWeight, TITLE_LIMITS.fontWeight)
    ),
    italic: readBoolean(value.italic, d.italic),
    color: readHexColor(value.color, d.color),
    align: readOneOf(value.align, TITLE_ALIGNS, d.align),
    lineHeight: limited(
      value.lineHeight,
      d.lineHeight,
      TITLE_LIMITS.lineHeight
    ),
    letterSpacing: limited(
      value.letterSpacing,
      d.letterSpacing,
      TITLE_LIMITS.letterSpacing
    ),
    strokeColor: readHexColor(value.strokeColor, d.strokeColor),
    strokeWidth: limited(
      value.strokeWidth,
      d.strokeWidth,
      TITLE_LIMITS.strokeWidth
    ),
    background: background
      ? {
          color: readHexColor(background.color, "#000000"),
          opacity: limited(background.opacity, 0.7, TITLE_LIMITS.opacity),
          padding: limited(background.padding, 0.4, TITLE_LIMITS.padding),
          radius: limited(background.radius, 0.2, TITLE_LIMITS.radius),
        }
      : null,
    shadow: readBoolean(value.shadow, d.shadow),
    subline: subline
      ? {
          scale: limited(subline.scale, 0.6, TITLE_LIMITS.sublineScale),
          color: readHexColor(subline.color, d.color),
          fontWeight: Math.round(
            limited(subline.fontWeight, 500, TITLE_LIMITS.fontWeight)
          ),
        }
      : null,
    accentColor: readNullableColor(value.accentColor),
    backdrop: backdrop
      ? {
          color: readHexColor(backdrop.color, "#000000"),
          opacity: limited(backdrop.opacity, 0.6, TITLE_LIMITS.opacity),
        }
      : null,
  };
};

/**
 * A stored title look inside the limits, a damaged field read as its
 * default. Null when the value is not an object.
 */
export const sanitizeTitleStyle = (value: unknown): TitleStyle | null => {
  if (!isPlainObject(value)) {
    return null;
  }
  const { content: _content, ...style } = sanitizeTextStyle(value.style);
  return {
    sample: readString(value.sample, DEFAULT_TEXT_STYLE.content).slice(
      0,
      MAX_SAMPLE_LENGTH
    ),
    style,
    x: readNumber(value.x, 0.5, 0, 1),
    y: readNumber(value.y, 0.5, 0, 1),
    scale: readNumber(value.scale, 1, MIN_TRANSFORM_SCALE, MAX_TRANSFORM_SCALE),
    animationIn: readAnimation(value.animationIn),
    animationOut: readAnimation(value.animationOut),
  };
};

/** The look of a title, to save as a preset. */
export const captureTitleStyle = (item: TextItem): TitleStyle => {
  const { content, ...style } = item.text;
  const transform = item.transform ?? DEFAULT_TRANSFORM;
  return {
    sample: content.slice(0, MAX_SAMPLE_LENGTH),
    style,
    x: transform.x,
    y: transform.y,
    scale: transform.scale,
    animationIn: item.animationIn ?? null,
    animationOut: item.animationOut ?? null,
  };
};

/**
 * The title restyled with a look: its words, timing, rotation and opacity
 * stay, everything else comes from the look.
 */
export const applyTitleStyle = (item: TextItem, look: TitleStyle): TextItem => {
  const { animationIn: _in, animationOut: _out, ...rest } = item;
  const transform = item.transform ?? DEFAULT_TRANSFORM;
  return {
    ...rest,
    text: { ...look.style, content: item.text.content },
    transform: { ...transform, x: look.x, y: look.y, scale: look.scale },
    ...(look.animationIn ? { animationIn: { ...look.animationIn } } : {}),
    ...(look.animationOut ? { animationOut: { ...look.animationOut } } : {}),
  };
};

/** A new title in a look, showing the look's sample text. */
export const titleFromStyle = (
  look: TitleStyle,
  id: string,
  start: number,
  durationMs: number
): TextItem =>
  applyTitleStyle(
    {
      type: "text",
      id,
      start,
      durationMs,
      text: { ...DEFAULT_TEXT_STYLE, content: look.sample },
    },
    look
  );

const ALIGN_WORDS: Record<TextAlign, string> = {
  left: "left",
  center: "centred",
  right: "right",
};

/** One line under the preset's name, for example "Montserrat, centred, pop in". */
export const describeTitleStyle = (look: TitleStyle): string => {
  const parts = [look.style.fontFamily, ALIGN_WORDS[look.style.align]];
  if (look.style.background) {
    parts.push("background");
  }
  if (look.animationIn) {
    parts.push(`${ANIMATION_WORDS[look.animationIn.type].toLowerCase()} in`);
  }
  return parts.join(", ");
};
