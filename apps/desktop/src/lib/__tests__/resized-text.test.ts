import { describe, expect, test } from "bun:test";
import { resizedText } from "@/lib/resized-text";

const text = { fontSize: 40, width: 300 };

describe("resizing a text layer", () => {
  test("a corner changes the size of the text", () => {
    expect(resizedText(text, 1.5, 1.5)).toEqual({ fontSize: 60, width: 450 });
  });

  test("a side changes only where it wraps", () => {
    expect(resizedText(text, 0.5, 1)).toEqual({ width: 150 });
  });

  test("the box stays about a letter wide", () => {
    expect(resizedText(text, 0.01, 1)).toEqual({ width: 40 });
  });

  test("no resize changes nothing", () => {
    expect(resizedText(text, 1, 1)).toEqual({});
  });
});
