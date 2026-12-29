import { describe, expect, test } from "bun:test";
import { editorFooterFit } from "./editor-footer-fit";

// Between the toolbar and the right panel at its default width.
const footerWidthIn = (windowWidth: number) => windowWidth - 24 - 72 - 340;

describe("editorFooterFit", () => {
  test("a wide window shows every button", () => {
    expect(editorFooterFit(footerWidthIn(1440))).toBe("full");
    expect(editorFooterFit(footerWidthIn(1280))).toBe("full");
    expect(editorFooterFit(footerWidthIn(1024))).toBe("full");
  });

  test("the smallest window keeps Export beside Save", () => {
    expect(editorFooterFit(footerWidthIn(900))).toBe("compact");
  });

  test("a narrower editor moves Export, then the canvas size", () => {
    expect(editorFooterFit(399)).toBe("narrow");
    expect(editorFooterFit(303)).toBe("tiny");
  });

  // The right panel is at its minimum of 200 px in both.
  test("the smallest window with the AI panel or a split still has Save", () => {
    expect(editorFooterFit(485 - 24 - 66 - 200)).toBe("tiny");
    expect(editorFooterFit(450 - 24 - 66 - 200)).toBe("mini");
  });
});
