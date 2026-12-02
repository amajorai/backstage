import { describe, expect, test } from "bun:test";
import {
  fontLoadStrings,
  getExportLayers,
  isPageBackgroundLayer,
  konvaFontString,
} from "@/lib/export-layers";
import {
  hasVisibleTextBackground,
  layoutText,
  type MeasureText,
  wordWrapLines,
} from "@/lib/text-layout";
import type { Layer, ShapeLayer, TextLayer } from "@/stores/use-editor-store";

/** Every character 10 px wide, ascent 16, descent 4. */
const measure: MeasureText = (t) => ({
  width: t.length * 10,
  ascent: 16,
  descent: 4,
});

const base = {
  name: "L",
  visible: true,
  locked: false,
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
};

const text = (over: Partial<TextLayer>): TextLayer => ({
  ...base,
  id: "t",
  type: "text",
  text: "Hi",
  width: 100,
  fontSize: 20,
  fontFamily: "Inter",
  fontStyle: "normal",
  fill: "#000",
  stroke: "",
  strokeWidth: 0,
  shadowColor: "",
  shadowBlur: 0,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  ...over,
});

const rect = (over: Partial<ShapeLayer>): ShapeLayer => ({
  ...base,
  id: "r",
  type: "shape",
  shapeType: "rect",
  width: 10,
  height: 10,
  fill: "#fff",
  stroke: "",
  strokeWidth: 0,
  cornerRadius: 0,
  ...over,
});

describe("wordWrapLines", () => {
  test("wraps at spaces within the width", () => {
    expect(wordWrapLines("aaa bbb ccc", 75, measure)).toEqual([
      "aaa bbb",
      "ccc",
    ]);
  });

  test("breaks a lone word wider than the box by characters (B34)", () => {
    expect(wordWrapLines("abcdefghij", 40, measure)).toEqual([
      "abcd",
      "efgh",
      "ij",
    ]);
  });

  test("keeps empty paragraphs", () => {
    expect(wordWrapLines("a\n\nb", 100, measure)).toEqual(["a", "", "b"]);
  });
});

describe("layoutText", () => {
  test("centre alignment anchors at the box centre; lines start at centre minus half", () => {
    const l = layoutText(
      text({ text: "abcd", align: "center", width: 100 }),
      measure
    );
    expect(l.anchorX).toBe(50);
    expect(l.lines[0].left).toBe(30);
  });

  test("right alignment anchors at the box's right edge", () => {
    const l = layoutText(
      text({ text: "ab", align: "right", width: 100 }),
      measure
    );
    expect(l.anchorX).toBe(100);
    expect(l.lines[0].left).toBe(80);
  });

  test("baselines follow Konva: (ascent - descent) / 2 + line height / 2, one line apart", () => {
    const l = layoutText(
      text({ text: "aaaa bbbb", width: 50, fontSize: 20, lineHeight: 1.5 }),
      measure
    );
    expect(l.lines.map((x) => x.baseline)).toEqual([21, 51]);
  });

  test("the background spans the whole box width plus padding (B34)", () => {
    const l = layoutText(
      text({
        text: "a",
        width: 120,
        backgroundColor: "#ff0",
        backgroundPadding: 6,
      }),
      measure
    );
    expect(l.background).toEqual({
      x: -6,
      y: -6,
      width: 132,
      height: 32,
      radius: 0,
      color: "#ff0",
    });
  });

  test("text transform applies before wrapping", () => {
    const l = layoutText(
      text({ text: "hello world", textTransform: "capitalize" }),
      measure
    );
    expect(l.lines.map((x) => x.text)).toEqual(["Hello", "World"]);
  });

  test("transparent backgrounds draw nothing", () => {
    expect(hasVisibleTextBackground("#00000000")).toBe(false);
    expect(hasVisibleTextBackground("rgba(1, 2, 3, 0)")).toBe(false);
    expect(hasVisibleTextBackground(" ")).toBe(false);
    expect(hasVisibleTextBackground("#000")).toBe(true);
  });
});

describe("export layers", () => {
  test("hidden layers, children of hidden groups and group headers are left out", () => {
    const layers: Layer[] = [
      { ...base, id: "g", type: "group", collapsed: false, visible: false },
      rect({ id: "child", groupId: "g" }),
      rect({ id: "hidden", visible: false }),
      rect({ id: "shown" }),
    ];
    expect(getExportLayers(layers).map((l) => l.id)).toEqual(["shown"]);
  });

  test("only the page Background rect at the origin counts as background", () => {
    expect(isPageBackgroundLayer(rect({ name: "Background" }))).toBe(true);
    expect(isPageBackgroundLayer(rect({ name: "Background", x: 5 }))).toBe(
      false
    );
    expect(isPageBackgroundLayer(rect({ name: "Card" }))).toBe(false);
  });

  test("font strings match Konva's (family with spaces quoted), one per font", () => {
    expect(
      konvaFontString(
        text({ fontFamily: "Open Sans, serif", fontStyle: "bold" })
      )
    ).toBe('bold normal 20px "Open Sans", serif');
    const fonts = fontLoadStrings([
      text({ id: "a" }),
      text({ id: "b" }),
      text({ id: "c", text: "   " }),
      text({ id: "d", fontSize: 30 }),
    ]);
    expect(fonts).toEqual([
      "normal normal 20px Inter",
      "normal normal 30px Inter",
    ]);
  });
});
