// The style of an image editor text layer, which a text style preset
// carries: font, size, weight and slant, colours, outline, decoration, case,
// spacing, alignment, shadow, glow and the background plate. The words, the
// box width and the position stay with the layer. Pure.

import {
  isPlainObject,
  readNumber,
  readOneOf,
  readString,
} from "@/lib/presets/sanitize-fields";
import type { TextLayer } from "@/stores/use-editor-store";

type FontStyle = TextLayer["fontStyle"];
type TextDecoration = NonNullable<TextLayer["textDecoration"]>;
type TextAlign = NonNullable<TextLayer["align"]>;
type TextCase = NonNullable<TextLayer["textTransform"]>;

export interface TextLayerStyle {
  fontFamily: string;
  /** Pixels on the canvas. */
  fontSize: number;
  fontStyle: FontStyle;
  fill: string;
  /** Outline colour; empty for none. */
  stroke: string;
  strokeWidth: number;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  textDecoration: TextDecoration;
  align: TextAlign;
  lineHeight: number;
  letterSpacing: number;
  textTransform: TextCase;
  /** Empty for no glow. */
  glowColor: string;
  glowSize: number;
  /** Plate behind the text; empty for none. */
  backgroundColor: string;
  backgroundPadding: number;
  backgroundCornerRadius: number;
}

export const TEXT_STYLE_PRESET_SCHEMA_VERSION = 1;

const FONT_STYLES: readonly FontStyle[] = [
  "normal",
  "bold",
  "italic",
  "bold italic",
];
const DECORATIONS: readonly TextDecoration[] = [
  "",
  "underline",
  "line-through",
  "underline line-through",
];
const ALIGNS: readonly TextAlign[] = ["left", "center", "right"];
const CASES: readonly TextCase[] = [
  "none",
  "uppercase",
  "lowercase",
  "capitalize",
];
const MAX_COLOR_LENGTH = 64;
const MAX_FONT_NAME_LENGTH = 200;

/** What a text layer draws when an optional field is absent (layer-renderers.tsx). */
const ABSENT = {
  textDecoration: "" as TextDecoration,
  align: "left" as TextAlign,
  lineHeight: 1,
  letterSpacing: 0,
  textTransform: "none" as TextCase,
  glowColor: "",
  glowSize: 0,
  backgroundColor: "",
  backgroundPadding: 4,
  backgroundCornerRadius: 0,
};

export const DEFAULT_TEXT_LAYER_STYLE: TextLayerStyle = {
  fontFamily: "Inter",
  fontSize: 48,
  fontStyle: "normal",
  fill: "#ffffff",
  stroke: "",
  strokeWidth: 0,
  shadowColor: "rgba(0,0,0,0.5)",
  shadowBlur: 0,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  ...ABSENT,
};

/** The style of a text layer, every optional field filled in. */
export const captureTextLayerStyle = (layer: TextLayer): TextLayerStyle => ({
  fontFamily: layer.fontFamily,
  fontSize: layer.fontSize,
  fontStyle: layer.fontStyle,
  fill: layer.fill,
  stroke: layer.stroke,
  strokeWidth: layer.strokeWidth,
  shadowColor: layer.shadowColor,
  shadowBlur: layer.shadowBlur,
  shadowOffsetX: layer.shadowOffsetX,
  shadowOffsetY: layer.shadowOffsetY,
  textDecoration: layer.textDecoration ?? ABSENT.textDecoration,
  align: layer.align ?? ABSENT.align,
  lineHeight: layer.lineHeight ?? ABSENT.lineHeight,
  letterSpacing: layer.letterSpacing ?? ABSENT.letterSpacing,
  textTransform: layer.textTransform ?? ABSENT.textTransform,
  glowColor: layer.glowColor ?? ABSENT.glowColor,
  glowSize: layer.glowSize ?? ABSENT.glowSize,
  backgroundColor: layer.backgroundColor ?? ABSENT.backgroundColor,
  backgroundPadding: layer.backgroundPadding ?? ABSENT.backgroundPadding,
  backgroundCornerRadius:
    layer.backgroundCornerRadius ?? ABSENT.backgroundCornerRadius,
});

/**
 * The layer update that gives a text layer the style: every style field, so
 * nothing of the old style is left over. Goes through the panel's
 * `onUpdate`, which makes it one undo step.
 */
export const textLayerStyleUpdate = (
  style: TextLayerStyle
): Partial<TextLayer> => ({ ...style });

const readColor = (value: unknown, fallback: string): string =>
  typeof value === "string" && value.length <= MAX_COLOR_LENGTH
    ? value
    : fallback;

/**
 * A stored text style inside sane limits, a missing or damaged field read
 * as the default. Null when the value is not an object.
 */
export const sanitizeTextLayerStyle = (
  value: unknown
): TextLayerStyle | null => {
  if (!isPlainObject(value)) {
    return null;
  }
  const d = DEFAULT_TEXT_LAYER_STYLE;
  const font = readString(value.fontFamily, "").trim();
  return {
    fontFamily:
      font && font.length <= MAX_FONT_NAME_LENGTH ? font : d.fontFamily,
    fontSize: readNumber(value.fontSize, d.fontSize, 1, 1000),
    fontStyle: readOneOf(value.fontStyle, FONT_STYLES, d.fontStyle),
    fill: readColor(value.fill, d.fill),
    stroke: readColor(value.stroke, d.stroke),
    strokeWidth: readNumber(value.strokeWidth, d.strokeWidth, 0, 100),
    shadowColor: readColor(value.shadowColor, d.shadowColor),
    shadowBlur: readNumber(value.shadowBlur, d.shadowBlur, 0, 200),
    shadowOffsetX: readNumber(value.shadowOffsetX, d.shadowOffsetX, -500, 500),
    shadowOffsetY: readNumber(value.shadowOffsetY, d.shadowOffsetY, -500, 500),
    textDecoration: readOneOf(
      value.textDecoration,
      DECORATIONS,
      d.textDecoration
    ),
    align: readOneOf(value.align, ALIGNS, d.align),
    lineHeight: readNumber(value.lineHeight, d.lineHeight, 0, 10),
    letterSpacing: readNumber(value.letterSpacing, d.letterSpacing, -50, 200),
    textTransform: readOneOf(value.textTransform, CASES, d.textTransform),
    glowColor: readColor(value.glowColor, d.glowColor),
    glowSize: readNumber(value.glowSize, d.glowSize, 0, 200),
    backgroundColor: readColor(value.backgroundColor, d.backgroundColor),
    backgroundPadding: readNumber(
      value.backgroundPadding,
      d.backgroundPadding,
      0,
      200
    ),
    backgroundCornerRadius: readNumber(
      value.backgroundCornerRadius,
      d.backgroundCornerRadius,
      0,
      200
    ),
  };
};

/** One line under the preset's name, for example "Inter, 96px, bold". */
export const describeTextLayerStyle = (style: TextLayerStyle): string => {
  const parts = [style.fontFamily, `${Math.round(style.fontSize)}px`];
  const weight = style.fontStyle.trim();
  if (weight && weight !== "normal") {
    parts.push(weight);
  }
  if (style.textTransform === "uppercase") {
    parts.push("caps");
  }
  return parts.join(", ");
};
