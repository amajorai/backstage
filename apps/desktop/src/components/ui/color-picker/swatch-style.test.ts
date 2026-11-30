import { describe, expect, test } from "bun:test";
import { CHECKERBOARD_IMAGE, swatchStyle } from "./swatch-style";

const CLEAR = "rgba(0, 0, 0, 0)";
const HALF = "rgba(0, 0, 0, 0.5)";

describe("swatchStyle", () => {
  test("plain mode paints the color as is", () => {
    expect(swatchStyle(CLEAR)).toEqual({ backgroundColor: CLEAR });
  });

  test("clear-rgba shows the checkerboard only for a clear color", () => {
    expect(swatchStyle(CLEAR, "clear-rgba")).toEqual({
      backgroundColor: "transparent",
      backgroundImage: CHECKERBOARD_IMAGE,
      backgroundSize: "8px 8px",
    });
    expect(swatchStyle(HALF, "clear-rgba")).toEqual({
      backgroundColor: HALF,
      backgroundImage: "none",
      backgroundSize: "8px 8px",
    });
  });

  test("any-rgba draws every rgba color clear", () => {
    expect(swatchStyle(HALF, "any-rgba").backgroundColor).toBe("transparent");
    expect(swatchStyle(HALF, "any-rgba").backgroundImage).toBe("none");
    expect(swatchStyle("#fff", "any-rgba").backgroundColor).toBe("#fff");
  });
});
