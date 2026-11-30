import {
  type ColorValue,
  type HSVColorValue,
  hslToRgb,
  hsvToRgb,
  rgbToHsl,
} from "./color-convert";

/** Formats edited as three number channels plus alpha. */
export type ChannelFormat = "rgb" | "hsl" | "hsb";

export interface ChannelSpec {
  key: string;
  label: string;
  max: number;
}

interface ChannelFormatSpec {
  channels: readonly [ChannelSpec, ChannelSpec, ChannelSpec];
  /** Channel values shown in the inputs. */
  read: (color: ColorValue, hsv: HSVColorValue) => Record<string, number>;
  /** The color after one channel was typed. */
  write: (
    color: ColorValue,
    hsv: HSVColorValue,
    key: string,
    value: number
  ) => ColorValue;
  /** Alpha (0 to 1) shown in the alpha input. */
  readAlpha: (color: ColorValue, hsv: HSVColorValue) => number;
  /** The color after the alpha percentage was typed. */
  writeAlpha: (
    color: ColorValue,
    hsv: HSVColorValue,
    alpha: number
  ) => ColorValue;
}

const HUE: ChannelSpec = { key: "h", label: "Hue degree (0-360)", max: 360 };
const SATURATION: ChannelSpec = {
  key: "s",
  label: "Saturation percentage (0-100)",
  max: 100,
};
const byteChannel = (key: string, name: string): ChannelSpec => ({
  key,
  label: `${name} color component (0-255)`,
  max: 255,
});

const fromColor = {
  readAlpha: (color: ColorValue) => color.a ?? 1,
  writeAlpha: (color: ColorValue, _hsv: HSVColorValue, alpha: number) => ({
    ...color,
    a: alpha,
  }),
};

export const CHANNEL_FORMATS: Record<ChannelFormat, ChannelFormatSpec> = {
  rgb: {
    channels: [
      byteChannel("r", "Red"),
      byteChannel("g", "Green"),
      byteChannel("b", "Blue"),
    ],
    read: (color) => ({
      r: Math.round(color.r ?? 0),
      g: Math.round(color.g ?? 0),
      b: Math.round(color.b ?? 0),
    }),
    write: (color, _hsv, key, value) => ({ ...color, [key]: value }),
    ...fromColor,
  },
  hsl: {
    channels: [
      HUE,
      SATURATION,
      { key: "l", label: "Lightness percentage (0-100)", max: 100 },
    ],
    read: (color) => ({ ...rgbToHsl(color) }),
    write: (color, _hsv, key, value) =>
      hslToRgb({ ...rgbToHsl(color), [key]: value }, color.a ?? 1),
    ...fromColor,
  },
  hsb: {
    channels: [
      HUE,
      SATURATION,
      { key: "v", label: "Brightness percentage (0-100)", max: 100 },
    ],
    read: (_color, hsv) => ({ h: hsv.h ?? 0, s: hsv.s ?? 0, v: hsv.v ?? 0 }),
    write: (_color, hsv, key, value) => hsvToRgb({ ...hsv, [key]: value }),
    // The HSB inputs read and write alpha through the HSV color.
    readAlpha: (_color, hsv) => hsv.a ?? 1,
    writeAlpha: (_color, hsv, alpha) => ({ ...hsvToRgb(hsv), a: alpha }),
  },
};

/** A typed whole number from 0 to `max`, or null when it is out of range. */
export function parseChannelInput(text: string, max: number): number | null {
  const value = Number.parseInt(text, 10);
  if (Number.isNaN(value) || value < 0 || value > max) {
    return null;
  }
  return value;
}
