import { describe, expect, test } from "bun:test";
import {
  colorToString,
  hexToRgb,
  hslToRgb,
  hsvToRgb,
  parseColorString,
  rgbToHex,
  rgbToHsl,
  rgbToHsv,
} from "./color-convert";

const ORANGE = { r: 255, g: 128, b: 0, a: 1 };

describe("hex", () => {
  test("hexToRgb reads six digit hex with or without #, else black", () => {
    expect(hexToRgb("#ff8000")).toEqual(ORANGE);
    expect(hexToRgb("FF8000", 0.5)).toEqual({ ...ORANGE, a: 0.5 });
    expect(hexToRgb("#abc")).toEqual({ r: 0, g: 0, b: 0, a: 1 });
  });

  test("rgbToHex pads and rounds", () => {
    expect(rgbToHex({ r: 1, g: 15.6, b: 255, a: 1 })).toBe("#0110ff");
  });
});

describe("hsv and hsl", () => {
  test("rgbToHsv and back", () => {
    expect(rgbToHsv(ORANGE)).toEqual({ h: 30, s: 100, v: 100, a: 1 });
    expect(rgbToHsv({ r: 255, g: 0, b: 128, a: 1 }).h).toBe(330);
    expect(hsvToRgb({ h: 30, s: 100, v: 100, a: 1 })).toEqual(ORANGE);
  });

  test("grays have hue and saturation 0", () => {
    const gray = { r: 128, g: 128, b: 128, a: 1 };
    expect(rgbToHsv(gray)).toEqual({ h: 0, s: 0, v: 50, a: 1 });
    expect(rgbToHsl(gray)).toEqual({ h: 0, s: 0, l: 50 });
  });

  test("hsvToRgb gives black for negative hues", () => {
    expect(hsvToRgb({ h: -10, s: 100, v: 100, a: 1 })).toEqual({
      r: 0,
      g: 0,
      b: 0,
      a: 1,
    });
  });

  test("rgbToHsl and hslToRgb", () => {
    expect(rgbToHsl({ r: 0, g: 0, b: 255, a: 1 })).toEqual({
      h: 240,
      s: 100,
      l: 50,
    });
    expect(hslToRgb({ h: 120, s: 100, l: 25 }, 0.3)).toEqual({
      r: 0,
      g: 128,
      b: 0,
      a: 0.3,
    });
  });
});

describe("strings", () => {
  test("colorToString per format, with alpha when translucent", () => {
    expect(colorToString(ORANGE)).toBe("#ff8000");
    expect(colorToString(ORANGE, "rgb")).toBe("rgb(255, 128, 0)");
    expect(colorToString({ ...ORANGE, a: 0.5 }, "rgb")).toBe(
      "rgba(255, 128, 0, 0.5)"
    );
    expect(colorToString(ORANGE, "hsl")).toBe("hsl(30, 100%, 50%)");
    expect(colorToString({ ...ORANGE, a: 0.5 }, "hsb")).toBe(
      "hsba(30, 100%, 100%, 0.5)"
    );
  });

  test("parseColorString reads every format and rejects the rest", () => {
    expect(parseColorString(" #ff8000 ")).toEqual(ORANGE);
    expect(parseColorString("rgba(255, 128, 0, 0.5)")).toEqual({
      ...ORANGE,
      a: 0.5,
    });
    expect(parseColorString("hsl(240, 100%, 50%)")).toEqual({
      r: 0,
      g: 0,
      b: 255,
      a: 1,
    });
    expect(parseColorString("hsb(30, 100%, 100%)")).toEqual(ORANGE);
    expect(parseColorString("#12345")).toBeNull();
    expect(parseColorString("red")).toBeNull();
  });
});
