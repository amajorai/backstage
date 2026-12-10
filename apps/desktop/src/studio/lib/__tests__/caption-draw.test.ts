import { describe, expect, test } from "bun:test";
import type { CaptionCue } from "@/studio/ai/captions";
import {
  type CaptionLook,
  drawCaption,
  entranceMotion,
} from "@/studio/lib/compositor-caption";
import type { Canvas2D } from "@/studio/lib/compositor-types";
import { DEFAULT_CAPTION_SETTINGS } from "@/studio/types";

interface Call {
  name: string;
  args: unknown[];
  /** The fill or stroke style when the call was made. */
  style: unknown;
}

/** A 2D context that records calls; text is 10 px a character. */
const createRecorder = () => {
  const calls: Call[] = [];
  const values = new Map<string | symbol, unknown>();
  const context = new Proxy(
    {},
    {
      get: (_target, property) => {
        if (values.has(property)) {
          return values.get(property);
        }
        if (property === "measureText") {
          return (text: string) => ({ width: text.length * 10 });
        }
        return (...args: unknown[]) => {
          const style =
            property === "strokeText"
              ? values.get("strokeStyle")
              : values.get("fillStyle");
          calls.push({ name: String(property), args, style });
        };
      },
      set: (_target, property, value) => {
        values.set(property, value);
        return true;
      },
    }
  ) as unknown as Canvas2D;
  return { context, calls };
};

const CUE: CaptionCue = {
  text: "one two three",
  start: 0,
  end: 1500,
  words: [
    { text: "one", start: 0, end: 300 },
    { text: "two", start: 400, end: 700 },
    { text: "three", start: 800, end: 1100 },
  ],
};

const OUTPUT = { outputWidth: 1000, outputHeight: 1000 };

const draw = (changes: Partial<CaptionLook>, timeMs = 500) => {
  const { context, calls } = createRecorder();
  drawCaption(
    context,
    OUTPUT,
    { ...DEFAULT_CAPTION_SETTINGS, ...changes },
    { cue: CUE, timeMs }
  );
  return calls;
};

const filled = (calls: Call[]) =>
  calls
    .filter((call) => call.name === "fillText")
    .map((call) => [call.args[0], call.style]);

describe("entranceMotion", () => {
  test("every entrance ends at full size, fully shown, in place", () => {
    for (const entrance of ["none", "pop", "fade", "rise", "bounce"] as const) {
      const end = entranceMotion(entrance, 1);
      expect(end.scale).toBeCloseTo(1);
      expect(end.alpha).toBe(1);
      expect(end.offsetY).toBeCloseTo(0);
    }
  });

  test("each entrance starts its own way", () => {
    expect(entranceMotion("none", 0)).toEqual({
      scale: 1,
      alpha: 1,
      offsetY: 0,
    });
    expect(entranceMotion("pop", 0).scale).toBeCloseTo(0.55);
    expect(entranceMotion("pop", 0).alpha).toBe(0);
    expect(entranceMotion("fade", 0)).toMatchObject({ scale: 1, alpha: 0 });
    expect(entranceMotion("rise", 0).offsetY).toBeCloseTo(0.45);
    expect(entranceMotion("bounce", 0).alpha).toBe(0);
    // A pop overshoots full size on the way.
    expect(entranceMotion("pop", 0.6).scale).toBeGreaterThan(1);
    // Progress outside 0 to 1 is held at the ends.
    expect(entranceMotion("fade", 3)).toEqual(entranceMotion("fade", 1));
  });
});

describe("drawCaption", () => {
  test("the classic look: a plate and every word in the text colour", () => {
    const calls = draw({});
    expect(calls.filter((call) => call.name === "fill")).toHaveLength(1);
    expect(filled(calls)).toEqual([
      ["one", "#ffffff"],
      ["two", "#ffffff"],
      ["three", "#ffffff"],
    ]);
    expect(calls.some((call) => call.name === "strokeText")).toBe(false);
  });

  test("a word highlight colours the word being said; karaoke every word said", () => {
    const look = { highlightColor: "#facc15", plateOpacity: 0 };
    expect(filled(draw({ ...look, highlight: "color" }))).toEqual([
      ["one", "#ffffff"],
      ["two", "#facc15"],
      ["three", "#ffffff"],
    ]);
    expect(filled(draw({ ...look, highlight: "spoken" }))).toEqual([
      ["one", "#facc15"],
      ["two", "#facc15"],
      ["three", "#ffffff"],
    ]);
  });

  test("a box highlight fills a box behind the word being said only", () => {
    const calls = draw({
      highlight: "box",
      highlightColor: "#7c3aed",
      plateOpacity: 0,
    });
    const boxes = calls.filter((call) => call.name === "fill");
    expect(boxes).toHaveLength(1);
    expect(boxes[0].style).toBe("#7c3aed");
  });

  test("an outline strokes each word before it is filled, in upper case", () => {
    const calls = draw({
      strokeWidth: 0.1,
      strokeColor: "#000000",
      uppercase: true,
      reveal: "build",
    });
    const text = calls.filter(
      (call) => call.name === "strokeText" || call.name === "fillText"
    );
    expect(text.map((call) => [call.name, call.args[0]])).toEqual([
      ["strokeText", "ONE"],
      ["fillText", "ONE"],
      ["strokeText", "TWO"],
      ["fillText", "TWO"],
    ]);
  });

  test("a word whose entrance has not shown yet is not drawn", () => {
    const calls = draw(
      { reveal: "build", entrance: "fade", entranceMs: 200, plateOpacity: 0 },
      400
    );
    expect(filled(calls).map(([text]) => text)).toEqual(["one"]);
  });
});
