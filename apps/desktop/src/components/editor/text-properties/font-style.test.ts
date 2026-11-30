import { describe, expect, test } from "bun:test";
import type { TextLayer } from "@/stores/use-editor-store";
import {
  hasTextStyle,
  toggleDecoration,
  toggleFontStyle,
  toggleTextStyle,
} from "./font-style";

describe("toggleFontStyle", () => {
  test("bold switches bold and keeps italic", () => {
    expect(toggleFontStyle("normal", "bold")).toBe("bold");
    expect(toggleFontStyle("italic", "bold")).toBe("bold italic");
    expect(toggleFontStyle("bold", "bold")).toBe("normal");
    expect(toggleFontStyle("bold italic", "bold")).toBe("italic");
  });

  test("italic switches italic and keeps bold", () => {
    expect(toggleFontStyle("normal", "italic")).toBe("italic");
    expect(toggleFontStyle("bold", "italic")).toBe("bold italic");
    expect(toggleFontStyle("italic", "italic")).toBe("normal");
    expect(toggleFontStyle("bold italic", "italic")).toBe("bold");
  });
});

describe("toggleDecoration", () => {
  test("underline switches underline and keeps strike-through", () => {
    expect(toggleDecoration(undefined, "underline")).toBe("underline");
    expect(toggleDecoration("line-through", "underline")).toBe(
      "underline line-through"
    );
    expect(toggleDecoration("underline", "underline")).toBe("");
    expect(toggleDecoration("underline line-through", "underline")).toBe(
      "line-through"
    );
  });

  test("strike-through switches strike-through and keeps underline", () => {
    expect(toggleDecoration("", "line-through")).toBe("line-through");
    expect(toggleDecoration("underline", "line-through")).toBe(
      "underline line-through"
    );
    expect(toggleDecoration("underline line-through", "line-through")).toBe(
      "underline"
    );
  });
});

describe("text style buttons", () => {
  const layer = {
    fontStyle: "bold",
    textDecoration: "underline",
  } as TextLayer;

  test("hasTextStyle reads font style and decoration", () => {
    expect(hasTextStyle(layer, "bold")).toBe(true);
    expect(hasTextStyle(layer, "italic")).toBe(false);
    expect(hasTextStyle(layer, "underline")).toBe(true);
    expect(hasTextStyle(layer, "line-through")).toBe(false);
  });

  test("toggleTextStyle updates only the matching field", () => {
    expect(toggleTextStyle(layer, "italic")).toEqual({
      fontStyle: "bold italic",
    });
    expect(toggleTextStyle(layer, "line-through")).toEqual({
      textDecoration: "underline line-through",
    });
  });
});
