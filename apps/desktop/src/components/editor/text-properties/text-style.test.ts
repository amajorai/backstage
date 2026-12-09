import { describe, expect, test } from "bun:test";
import type { TextLayer } from "@/stores/use-editor-store";
import {
  captureTextLayerStyle,
  DEFAULT_TEXT_LAYER_STYLE,
  describeTextLayerStyle,
  sanitizeTextLayerStyle,
  type TextLayerStyle,
  textLayerStyleUpdate,
} from "./text-style";
import { builtInTextStylePresets } from "./text-style-presets-store";

const plainLayer = (): TextLayer => ({
  id: "t1",
  name: "Title",
  visible: true,
  locked: false,
  x: 40,
  y: 60,
  rotation: 5,
  scaleX: 1.5,
  scaleY: 1.5,
  opacity: 0.9,
  type: "text",
  text: "Hello",
  width: 300,
  fontSize: 32,
  fontFamily: "Roboto",
  fontStyle: "italic",
  fill: "#222222",
  stroke: "#ff0000",
  strokeWidth: 2,
  shadowColor: "#000000",
  shadowBlur: 4,
  shadowOffsetX: 1,
  shadowOffsetY: 2,
});

const styledLayer = (): TextLayer => ({
  ...plainLayer(),
  textDecoration: "underline",
  align: "center",
  lineHeight: 1.4,
  letterSpacing: 3,
  textTransform: "uppercase",
  glowColor: "#00ffcc",
  glowSize: 12,
  backgroundColor: "#101010",
  backgroundPadding: 10,
  backgroundCornerRadius: 6,
});

describe("text layer styles", () => {
  test("capture takes every style field and nothing else", () => {
    const style = captureTextLayerStyle(styledLayer());
    expect(style).toEqual({
      fontFamily: "Roboto",
      fontSize: 32,
      fontStyle: "italic",
      fill: "#222222",
      stroke: "#ff0000",
      strokeWidth: 2,
      shadowColor: "#000000",
      shadowBlur: 4,
      shadowOffsetX: 1,
      shadowOffsetY: 2,
      textDecoration: "underline",
      align: "center",
      lineHeight: 1.4,
      letterSpacing: 3,
      textTransform: "uppercase",
      glowColor: "#00ffcc",
      glowSize: 12,
      backgroundColor: "#101010",
      backgroundPadding: 10,
      backgroundCornerRadius: 6,
    });
  });

  test("absent optional fields are captured as what the layer draws", () => {
    const style = captureTextLayerStyle(plainLayer());
    expect(style).toMatchObject({
      textDecoration: "",
      align: "left",
      lineHeight: 1,
      letterSpacing: 0,
      textTransform: "none",
      glowColor: "",
      glowSize: 0,
      backgroundColor: "",
      backgroundPadding: 4,
      backgroundCornerRadius: 0,
    });
  });

  test("apply replaces the whole style and keeps words, box and transform", () => {
    const target = plainLayer();
    const style = captureTextLayerStyle(styledLayer());
    const update = textLayerStyleUpdate(style);
    const applied = { ...target, ...update } as TextLayer;
    expect(captureTextLayerStyle(applied)).toEqual(style);
    for (const key of [
      "text",
      "width",
      "x",
      "y",
      "rotation",
      "scaleX",
      "scaleY",
      "opacity",
      "id",
      "name",
    ] as const) {
      expect(key in update).toBe(false);
    }

    // Applying a plain style removes the plate and glow of a styled layer.
    const back = {
      ...styledLayer(),
      ...textLayerStyleUpdate(captureTextLayerStyle(plainLayer())),
    } as TextLayer;
    expect(back.backgroundColor).toBe("");
    expect(back.glowSize).toBe(0);
  });

  test("sanitize keeps a valid style and repairs a damaged one", () => {
    const style = captureTextLayerStyle(styledLayer());
    expect(sanitizeTextLayerStyle(JSON.parse(JSON.stringify(style)))).toEqual(
      style
    );
    const repaired = sanitizeTextLayerStyle({
      fontFamily: "   ",
      fontSize: 5000,
      fontStyle: "heavy",
      fill: 42,
      align: "justify",
      lineHeight: -3,
      backgroundPadding: Number.POSITIVE_INFINITY,
      glowColor: "x".repeat(500),
    }) as TextLayerStyle;
    expect(repaired).toMatchObject({
      fontFamily: "Inter",
      fontSize: 1000,
      fontStyle: "normal",
      fill: "#ffffff",
      align: "left",
      lineHeight: 0,
      backgroundPadding: 4,
      glowColor: "",
    });
    expect(sanitizeTextLayerStyle("bold")).toBeNull();
    expect(sanitizeTextLayerStyle({})).toEqual(DEFAULT_TEXT_LAYER_STYLE);
  });

  test("built-in text styles are complete and valid", () => {
    const presets = builtInTextStylePresets();
    expect(presets.length).toBe(3);
    for (const preset of presets) {
      expect(sanitizeTextLayerStyle(preset.value)).toEqual(preset.value);
    }
  });

  test("describe names font, size, weight and case", () => {
    expect(describeTextLayerStyle(captureTextLayerStyle(styledLayer()))).toBe(
      "Roboto, 32px, italic, caps"
    );
    expect(describeTextLayerStyle(DEFAULT_TEXT_LAYER_STYLE)).toBe(
      "Inter, 48px"
    );
  });
});
