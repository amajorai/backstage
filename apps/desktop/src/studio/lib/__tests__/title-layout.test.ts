import { describe, expect, test } from "bun:test";
import {
  animationMotion,
  layoutTitle,
  type MeasureText,
  titleMotion,
} from "@/studio/lib/title-layout";
import { BUILT_IN_TITLES } from "@/studio/presets/built-in-titles";
import { titleFromStyle } from "@/studio/presets/title-style";
import { DEFAULT_TEXT_STYLE, type TextItem } from "@/studio/types";

// Every character is 10 px wide, whatever the font.
const measure: MeasureText = (text, _font, letterSpacingPx) =>
  text.length * (10 + letterSpacingPx);

const WIDTH = 1920;
const HEIGHT = 1080;

const item = (patch: Partial<TextItem["text"]> = {}): TextItem => ({
  type: "text",
  id: "t",
  start: 0,
  durationMs: 4000,
  text: {
    ...DEFAULT_TEXT_STYLE,
    content: "Hello",
    fontSize: 0.1,
    lineHeight: 1,
    letterSpacing: 0,
    background: null,
    subline: null,
    accentColor: null,
    backdrop: null,
    ...patch,
  },
  transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 },
});

describe("title layout", () => {
  test("a centred title sits around its anchor, sized from the shorter side", () => {
    const layout = layoutTitle(
      item({ align: "center" }),
      WIDTH,
      HEIGHT,
      measure
    );
    expect(layout.fontSize).toBe(108);
    expect(layout.lines).toHaveLength(1);
    expect(layout.box.width).toBe(50);
    expect(layout.box.x).toBe(960 - 25);
    expect(layout.box.y + layout.box.height / 2).toBe(540);
    expect(layout.lines[0].x).toBe(960);
    expect(layout.alpha).toBe(1);
  });

  test("left and right aligned titles keep their anchored edge put", () => {
    const left = layoutTitle(
      {
        ...item({ align: "left" }),
        transform: { x: 0.1, y: 0.8, scale: 1, rotation: 0, opacity: 1 },
      },
      WIDTH,
      HEIGHT,
      measure
    );
    expect(left.box.x).toBe(192);
    const right = layoutTitle(
      {
        ...item({ align: "right" }),
        transform: { x: 0.9, y: 0.8, scale: 1, rotation: 0, opacity: 1 },
      },
      WIDTH,
      HEIGHT,
      measure
    );
    expect(right.box.x + right.box.width).toBe(1728);
  });

  test("Enter starts a new line; later lines take the second line style", () => {
    const layout = layoutTitle(
      item({
        content: "Jane Doe\nHead of Design",
        subline: { scale: 0.5, color: "#cccccc", fontWeight: 400 },
      }),
      WIDTH,
      HEIGHT,
      measure
    );
    expect(layout.lines.map((line) => line.text)).toEqual([
      "Jane Doe",
      "Head of Design",
    ]);
    expect(layout.lines[1].fontSize).toBe(layout.lines[0].fontSize / 2);
    expect(layout.lines[1].color).toBe("#cccccc");
    expect(layout.lines[1].y).toBeGreaterThan(layout.lines[0].y);
  });

  test("a line wider than the frame wraps at spaces", () => {
    const words = Array.from({ length: 40 }, () => "word").join(" ");
    const layout = layoutTitle(
      item({ content: words }),
      WIDTH,
      HEIGHT,
      measure
    );
    expect(layout.lines.length).toBeGreaterThan(1);
    for (const line of layout.lines) {
      expect(measure(line.text, "", 0)).toBeLessThanOrEqual(WIDTH * 0.9);
    }
  });

  test("background, accent bar and frame tint come from the style", () => {
    const layout = layoutTitle(
      item({
        background: {
          color: "#000000",
          opacity: 0.5,
          padding: 0.5,
          radius: 0.2,
        },
        accentColor: "#ff0000",
        backdrop: { color: "#111111", opacity: 0.4 },
      }),
      WIDTH,
      HEIGHT,
      measure
    );
    expect(layout.background?.rect).toEqual(layout.box);
    expect(layout.background?.opacity).toBe(0.5);
    expect(layout.accent?.color).toBe("#ff0000");
    expect(layout.backdrop).toEqual({ color: "#111111", opacity: 0.4 });
    // The padding and the accent bar make the box wider than the text.
    expect(layout.box.width).toBeGreaterThan(50 + 108);
  });

  test("every built-in design lays out inside the frame", () => {
    for (const entry of BUILT_IN_TITLES) {
      const layout = layoutTitle(
        titleFromStyle(entry.look, entry.id, 0, 4000),
        WIDTH,
        HEIGHT,
        measure
      );
      expect(layout.box.x).toBeGreaterThanOrEqual(0);
      expect(layout.box.y).toBeGreaterThanOrEqual(0);
      expect(layout.box.x + layout.box.width).toBeLessThanOrEqual(WIDTH);
      expect(layout.box.y + layout.box.height).toBeLessThanOrEqual(HEIGHT);
    }
  });
});

describe("title animations", () => {
  test("no animation is still; a fade goes from clear to solid", () => {
    expect(animationMotion(undefined, 0, false).alpha).toBe(1);
    expect(
      animationMotion({ type: "fade", durationMs: 400 }, 0, false).alpha
    ).toBe(0);
    expect(
      animationMotion({ type: "fade", durationMs: 400 }, 1, false).alpha
    ).toBe(1);
  });

  test("a slide up starts below and ends in place; leaving goes on up", () => {
    const slide = { type: "slide-up", durationMs: 400 } as const;
    expect(animationMotion(slide, 0, false).offsetY).toBeGreaterThan(0);
    expect(animationMotion(slide, 1, false).offsetY).toBe(0);
    expect(animationMotion(slide, 0, true).offsetY).toBeLessThan(0);
  });

  test("a typewriter shows the characters in order", () => {
    const typed = {
      ...item({ content: "abcd\nef" }),
      animationIn: { type: "typewriter", durationMs: 1000 },
    } satisfies TextItem;
    const half = layoutTitle(typed, WIDTH, HEIGHT, measure, 0.5, 0);
    expect(half.lines.map((line) => line.visibleText)).toEqual(["abc", ""]);
    const done = layoutTitle(typed, WIDTH, HEIGHT, measure, 1, 0);
    expect(done.lines.map((line) => line.visibleText)).toEqual(["abcd", "ef"]);
  });

  test("entry and exit combine; a title fully out is invisible", () => {
    const both = {
      animationIn: { type: "fade", durationMs: 400 },
      animationOut: { type: "fade", durationMs: 400 },
    } as const;
    expect(titleMotion(both, 1, 0).alpha).toBe(1);
    expect(titleMotion(both, 1, 1).alpha).toBe(0);
    expect(titleMotion(both, 0.5, 0.5).alpha).toBeLessThan(1);
  });
});
