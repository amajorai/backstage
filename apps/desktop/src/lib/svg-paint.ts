/**
 * Colours of the editor (any CSS colour the canvas accepts: hex with or without
 * alpha, rgb(a), hsl(a), named, transparent) written as SVG 1.1 paint: a
 * six-digit hex colour plus a separate opacity. SVG 1.1 viewers and libraries
 * (resvg, Inkscape, librsvg, print tools) do not read rgba(), hsla(), #rrggbbaa
 * or "transparent", and draw such a fill black or not at all.
 */

export interface Rgba {
  r: number;
  g: number;
  b: number;
  /** 0..1 */
  a: number;
}

/** An SVG 1.1 colour and its opacity (undefined when fully opaque). */
export interface SvgColor {
  color: string;
  opacity?: number;
}

const HEX = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FUNCTION = /^(rgba?|hsla?)\(\s*([^()]*)\)$/i;
const ARG_SEPARATOR = /\s*,\s*|\s*\/\s*|\s+/;
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** CSS4 names SVG 1.1 lacks; every other SVG 1.1 colour keyword passes as is. */
const CSS4_NAMES: Record<string, Rgba> = {
  transparent: { r: 0, g: 0, b: 0, a: 0 },
  rebeccapurple: { r: 102, g: 51, b: 153, a: 1 },
};

const clamp = (n: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, n));

/** A plain number, or a percentage of `percentOf` ("50%" of 255 is 127.5). */
const parseUnit = (text: string, percentOf: number): number | null => {
  const percent = text.endsWith("%");
  const body = percent ? text.slice(0, -1) : text;
  if (!NUMBER.test(body)) {
    return null;
  }
  const n = Number.parseFloat(body);
  return percent ? (n / 100) * percentOf : n;
};

const parseHue = (text: string): number | null => {
  const deg = text.toLowerCase().endsWith("deg") ? text.slice(0, -3) : text;
  if (!NUMBER.test(deg)) {
    return null;
  }
  return ((Number.parseFloat(deg) % 360) + 360) % 360;
};

const hslToRgb = (
  h: number,
  s: number,
  l: number
): [number, number, number] => {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) =>
    l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
};

const parseHex = (hex: string): Rgba => {
  const digits = hex.length <= 4 ? [...hex].map((d) => d + d).join("") : hex;
  const byte = (i: number) => Number.parseInt(digits.slice(i, i + 2), 16);
  return {
    r: byte(0),
    g: byte(2),
    b: byte(4),
    a: digits.length === 8 ? byte(6) / 255 : 1,
  };
};

const parseFunction = (name: string, body: string): Rgba | null => {
  const args = body.trim().split(ARG_SEPARATOR).filter(Boolean);
  if (args.length !== 3 && args.length !== 4) {
    return null;
  }
  const alpha = args.length === 4 ? parseUnit(args[3], 1) : 1;
  if (alpha === null) {
    return null;
  }
  let channels: [number, number, number];
  if (name.startsWith("rgb")) {
    const values = args.slice(0, 3).map((arg) => parseUnit(arg, 255));
    if (values.some((v) => v === null)) {
      return null;
    }
    channels = values as [number, number, number];
  } else {
    const h = parseHue(args[0]);
    const s = parseUnit(args[1], 1);
    const l = parseUnit(args[2], 1);
    if (h === null || s === null || l === null) {
      return null;
    }
    channels = hslToRgb(h, clamp(s, 0, 1), clamp(l, 0, 1));
  }
  const [r, g, b] = channels.map((c) => clamp(Math.round(c), 0, 255));
  return { r, g, b, a: clamp(alpha, 0, 1) };
};

/** The colour as RGBA, or null for a keyword or a value that is not a colour. */
export const parseCssColor = (value: string): Rgba | null => {
  const text = value.trim();
  const hex = HEX.exec(text);
  if (hex) {
    return parseHex(hex[1]);
  }
  const fn = FUNCTION.exec(text);
  if (fn) {
    return parseFunction(fn[1].toLowerCase(), fn[2]);
  }
  return CSS4_NAMES[text.toLowerCase()] ?? null;
};

const hexByte = (n: number): string => n.toString(16).padStart(2, "0");

/**
 * The colour in SVG 1.1 form, or null for an empty value (no paint, as Konva
 * draws no fill or stroke for an empty colour). Keywords such as "red" or
 * "currentColor" are SVG 1.1 already and stay as they are.
 */
export const toSvgColor = (value: string | undefined): SvgColor | null => {
  const text = value?.trim() ?? "";
  if (!text) {
    return null;
  }
  const rgba = parseCssColor(text);
  if (!rgba) {
    return { color: text };
  }
  const color = `#${hexByte(rgba.r)}${hexByte(rgba.g)}${hexByte(rgba.b)}`;
  return rgba.a < 1 ? { color, opacity: rgba.a } : { color };
};

/**
 * `fill` / `stroke` / `flood` attributes for a colour: the hex colour and,
 * when translucent, `<kind>-opacity`. An empty colour paints nothing.
 */
export const svgPaintAttrs = (
  kind: "fill" | "stroke" | "flood",
  value: string | undefined
): Record<string, string | number | undefined> => {
  const paint = toSvgColor(value);
  const colorAttr = kind === "flood" ? "flood-color" : kind;
  if (!paint) {
    return kind === "fill" ? { fill: "none" } : {};
  }
  return { [colorAttr]: paint.color, [`${kind}-opacity`]: paint.opacity };
};
