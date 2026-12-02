import { describe, expect, test } from "bun:test";
import { parseCssColor, svgPaintAttrs, toSvgColor } from "@/lib/svg-paint";

describe("parseCssColor", () => {
  test("hex in 3, 4, 6 and 8 digits", () => {
    expect(parseCssColor("#f80")).toEqual({ r: 255, g: 136, b: 0, a: 1 });
    expect(parseCssColor("#f808")).toEqual({
      r: 255,
      g: 136,
      b: 0,
      a: 136 / 255,
    });
    expect(parseCssColor("#FF8000")).toEqual({ r: 255, g: 128, b: 0, a: 1 });
    expect(parseCssColor("#00000000")).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });

  test("rgb and rgba with commas, spaces, slash alpha and percentages", () => {
    expect(parseCssColor("rgba(255, 128, 0, 0.5)")).toEqual({
      r: 255,
      g: 128,
      b: 0,
      a: 0.5,
    });
    expect(parseCssColor("rgb(0 0 0 / 60%)")).toEqual({
      r: 0,
      g: 0,
      b: 0,
      a: 0.6,
    });
    expect(parseCssColor("rgb(100%, 0%, 50%)")).toEqual({
      r: 255,
      g: 0,
      b: 128,
      a: 1,
    });
  });

  test("hsl and hsla as the colour picker writes them", () => {
    expect(parseCssColor("hsl(30, 100%, 50%)")).toEqual({
      r: 255,
      g: 128,
      b: 0,
      a: 1,
    });
    expect(parseCssColor("hsla(120deg, 100%, 25%, 0.25)")).toEqual({
      r: 0,
      g: 128,
      b: 0,
      a: 0.25,
    });
  });

  test("transparent and rebeccapurple, which SVG 1.1 does not know", () => {
    expect(parseCssColor("transparent")?.a).toBe(0);
    expect(parseCssColor("RebeccaPurple")).toEqual({
      r: 102,
      g: 51,
      b: 153,
      a: 1,
    });
  });

  test("keywords SVG 1.1 knows and non-colours give null", () => {
    expect(parseCssColor("red")).toBeNull();
    expect(parseCssColor("rgb(1, 2)")).toBeNull();
    expect(parseCssColor("hsb(30, 100%, 50%)")).toBeNull();
  });
});

describe("SVG 1.1 paint", () => {
  test("translucent colours become hex plus an opacity", () => {
    expect(toSvgColor("rgba(0,0,0,0.6)")).toEqual({
      color: "#000000",
      opacity: 0.6,
    });
    expect(toSvgColor("#ff000080")).toEqual({
      color: "#ff0000",
      opacity: 128 / 255,
    });
    expect(toSvgColor("hsl(0, 100%, 50%)")).toEqual({ color: "#ff0000" });
  });

  test("keywords stay, an empty colour paints nothing", () => {
    expect(toSvgColor("red")).toEqual({ color: "red" });
    expect(toSvgColor("  ")).toBeNull();
    expect(svgPaintAttrs("fill", "")).toEqual({ fill: "none" });
    expect(svgPaintAttrs("stroke", "")).toEqual({});
  });

  test("attribute names per kind", () => {
    expect(svgPaintAttrs("fill", "rgba(255, 0, 0, 0.5)")).toEqual({
      fill: "#ff0000",
      "fill-opacity": 0.5,
    });
    expect(svgPaintAttrs("stroke", "#00ff00")).toEqual({
      stroke: "#00ff00",
      "stroke-opacity": undefined,
    });
    expect(svgPaintAttrs("flood", "transparent")).toEqual({
      "flood-color": "#000000",
      "flood-opacity": 0,
    });
  });
});
