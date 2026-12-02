import { describe, expect, test } from "bun:test";
import { CHANNEL_FORMATS, parseChannelInput } from "./channel-formats";
import { rgbToHsv } from "./color-convert";

const COLOR = { r: 255, g: 128, b: 0, a: 0.5 };
const HSV = rgbToHsv(COLOR);

describe("parseChannelInput", () => {
  test("whole numbers from 0 to max, else null", () => {
    expect(parseChannelInput("42", 100)).toBe(42);
    expect(parseChannelInput("0", 100)).toBe(0);
    expect(parseChannelInput("101", 100)).toBeNull();
    expect(parseChannelInput("-1", 100)).toBeNull();
    expect(parseChannelInput("", 100)).toBeNull();
  });
});

describe("CHANNEL_FORMATS", () => {
  test("rgb reads rounded channels and writes one channel", () => {
    const rgb = CHANNEL_FORMATS.rgb;
    expect(rgb.channels.map((c) => c.max)).toEqual([255, 255, 255]);
    expect(rgb.read({ ...COLOR, g: 127.6 }, HSV)).toEqual({
      r: 255,
      g: 128,
      b: 0,
    });
    expect(rgb.write(COLOR, HSV, "b", 10)).toEqual({ ...COLOR, b: 10 });
  });

  test("hsl writes through hsl and keeps the alpha", () => {
    const hsl = CHANNEL_FORMATS.hsl;
    expect(hsl.read(COLOR, HSV)).toEqual({ h: 30, s: 100, l: 50 });
    expect(hsl.write(COLOR, HSV, "h", 240)).toEqual({
      r: 0,
      g: 0,
      b: 255,
      a: 0.5,
    });
  });

  test("hsb reads and writes the hsv color, alpha included", () => {
    const hsb = CHANNEL_FORMATS.hsb;
    const hsv = { h: 30, s: 100, v: 100, a: 0.25 };
    expect(hsb.read(COLOR, hsv)).toEqual({ h: 30, s: 100, v: 100 });
    expect(hsb.write(COLOR, hsv, "v", 0)).toEqual({
      r: 0,
      g: 0,
      b: 0,
      a: 0.25,
    });
    expect(hsb.readAlpha(COLOR, hsv)).toBe(0.25);
    expect(hsb.writeAlpha(COLOR, hsv, 0.75)).toEqual({
      r: 255,
      g: 128,
      b: 0,
      a: 0.75,
    });
  });

  test("rgb and hsl read and write alpha on the rgb color", () => {
    for (const format of ["rgb", "hsl"] as const) {
      const spec = CHANNEL_FORMATS[format];
      expect(spec.readAlpha(COLOR, HSV)).toBe(0.5);
      expect(spec.writeAlpha(COLOR, HSV, 1)).toEqual({ ...COLOR, a: 1 });
    }
  });
});
