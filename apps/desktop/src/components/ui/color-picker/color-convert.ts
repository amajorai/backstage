export const colorFormats = ["hex", "rgb", "hsl", "hsb"] as const;

export type ColorFormat = (typeof colorFormats)[number];

export interface ColorValue {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface HSVColorValue {
  h: number;
  s: number;
  v: number;
  a: number;
}

export interface HSLColorValue {
  h: number;
  s: number;
  l: number;
}

type Triple = readonly [number, number, number];

const HEX_RGB_REGEX = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i;
const HEX_STRING_REGEX = /^#([a-fA-F0-9]{3}|[a-fA-F0-9]{6})$/;
const RGB_STRING_REGEX =
  /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)$/;
const HSL_STRING_REGEX =
  /^hsla?\(\s*(\d+)\s*,\s*(\d+)%\s*,\s*(\d+)%\s*(?:,\s*([\d.]+))?\s*\)$/;
const HSB_STRING_REGEX =
  /^hsba?\(\s*(\d+)\s*,\s*(\d+)%\s*,\s*(\d+)%\s*(?:,\s*([\d.]+))?\s*\)$/;

const toByte = (unit: number) => Math.round(unit * 255);

export function hexToRgb(hex: string, alpha?: number): ColorValue {
  const result = HEX_RGB_REGEX.exec(hex);
  return result
    ? {
        r: Number.parseInt(result[1] ?? "0", 16),
        g: Number.parseInt(result[2] ?? "0", 16),
        b: Number.parseInt(result[3] ?? "0", 16),
        a: alpha ?? 1,
      }
    : { r: 0, g: 0, b: 0, a: alpha ?? 1 };
}

export function rgbToHex(color: ColorValue): string {
  const toHex = (n: number) => Math.round(n).toString(16).padStart(2, "0");
  return `#${toHex(color.r)}${toHex(color.g)}${toHex(color.b)}`;
}

/** Hue in sixths of a turn for the largest channel; 0 for grays. */
function hueSixths(r: number, g: number, b: number, max: number, diff: number) {
  if (diff === 0) {
    return 0;
  }
  if (max === r) {
    return (g - b) / diff;
  }
  if (max === g) {
    return (b - r) / diff + 2;
  }
  return (r - g) / diff + 4;
}

export function rgbToHsv(color: ColorValue): HSVColorValue {
  const r = color.r / 255;
  const g = color.g / 255;
  const b = color.b / 255;
  const max = Math.max(r, g, b);
  const diff = max - Math.min(r, g, b);

  let h = Math.round((hueSixths(r, g, b, max, diff) % 6) * 60);
  if (h < 0) {
    h += 360;
  }

  return {
    h,
    s: Math.round((max === 0 ? 0 : diff / max) * 100),
    v: Math.round(max * 100),
    a: color.a,
  };
}

export function hsvToRgb(hsv: HSVColorValue): ColorValue {
  const h = hsv.h / 360;
  const s = hsv.s / 100;
  const v = hsv.v / 100;

  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);

  const sectors: Triple[] = [
    [v, t, p],
    [q, v, p],
    [p, v, t],
    [p, q, v],
    [t, p, v],
    [v, p, q],
  ];
  // Negative or NaN hues fall outside the table and give black.
  const [r, g, b] = sectors[i % 6] ?? [0, 0, 0];

  return { r: toByte(r), g: toByte(g), b: toByte(b), a: hsv.a };
}

export function rgbToHsl(color: ColorValue): HSLColorValue {
  const r = color.r / 255;
  const g = color.g / 255;
  const b = color.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const diff = max - min;
  const sum = max + min;
  const l = sum / 2;

  let h = hueSixths(r, g, b, max, diff);
  if (h < 0) {
    h += 6;
  }
  let s = 0;
  if (diff !== 0) {
    s = l > 0.5 ? diff / (2 - sum) : diff / sum;
  }

  return {
    h: Math.round((h / 6) * 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

/**
 * RGB for a hue in sixths of a turn (0 to 6), saturation and lightness (0 to
 * 1). Hues outside the turn give the gray `m`.
 */
function hslSixthsToRgb(
  sixths: number,
  s: number,
  l: number,
  alpha: number
): ColorValue {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((sixths % 2) - 1));
  const m = l - c / 2;

  const sectors: Triple[] = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ];
  const [r, g, b] =
    sixths >= 0 && sixths < 6
      ? (sectors[Math.floor(sixths)] ?? [0, 0, 0])
      : [0, 0, 0];

  return { r: toByte(r + m), g: toByte(g + m), b: toByte(b + m), a: alpha };
}

export function hslToRgb(hsl: HSLColorValue, alpha = 1): ColorValue {
  return hslSixthsToRgb((hsl.h / 360) * 6, hsl.s / 100, hsl.l / 100, alpha);
}

export function colorToString(
  color: ColorValue,
  format: ColorFormat = "hex"
): string {
  const translucent = color.a < 1;
  switch (format) {
    case "rgb":
      return translucent
        ? `rgba(${color.r}, ${color.g}, ${color.b}, ${color.a})`
        : `rgb(${color.r}, ${color.g}, ${color.b})`;
    case "hsl": {
      const hsl = rgbToHsl(color);
      return translucent
        ? `hsla(${hsl.h}, ${hsl.s}%, ${hsl.l}%, ${color.a})`
        : `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`;
    }
    case "hsb": {
      const hsv = rgbToHsv(color);
      return translucent
        ? `hsba(${hsv.h}, ${hsv.s}%, ${hsv.v}%, ${color.a})`
        : `hsb(${hsv.h}, ${hsv.s}%, ${hsv.v}%)`;
    }
    default:
      return rgbToHex(color);
  }
}

/** The three integer channels and optional alpha of an `xxx(...)` string. */
function matchChannels(
  regex: RegExp,
  text: string
): { channels: Triple; alpha: number } | null {
  const match = text.match(regex);
  if (!match) {
    return null;
  }
  const channel = (index: number) => Number.parseInt(match[index] ?? "0", 10);
  return {
    channels: [channel(1), channel(2), channel(3)],
    alpha: match[4] ? Number.parseFloat(match[4]) : 1,
  };
}

/** Parses hex, rgb(a), hsl(a) and hsb(a) strings; null when none match. */
export function parseColorString(value: string): ColorValue | null {
  const trimmed = value.trim();

  if (trimmed.startsWith("#") && HEX_STRING_REGEX.test(trimmed)) {
    return hexToRgb(trimmed);
  }

  const rgb = matchChannels(RGB_STRING_REGEX, trimmed);
  if (rgb) {
    const [r, g, b] = rgb.channels;
    return { r, g, b, a: rgb.alpha };
  }

  const hsl = matchChannels(HSL_STRING_REGEX, trimmed);
  if (hsl) {
    const [h, s, l] = hsl.channels;
    // Hue as degrees / 60 here (hslToRgb uses degrees / 360 * 6): the two
    // round apart in the last bit for some colors, kept as they were.
    return hslSixthsToRgb(h / 60, s / 100, l / 100, hsl.alpha);
  }

  const hsb = matchChannels(HSB_STRING_REGEX, trimmed);
  if (hsb) {
    const [h, s, v] = hsb.channels;
    return hsvToRgb({ h, s, v, a: hsb.alpha });
  }

  return null;
}
