import { describe, expect, test } from "bun:test";
import {
  ARTBOARD_GAP,
  ARTBOARD_PADDING,
  artboardLeft,
  boardSize,
  fitBoard,
  MAX_ZOOM,
  MIN_ZOOM,
  panForZoom,
  wheelZoom,
} from "./artboard-layout";

describe("artboard layout", () => {
  test("artboards sit side by side after the padding", () => {
    expect(artboardLeft(0, 500)).toBe(ARTBOARD_PADDING);
    expect(artboardLeft(2, 500)).toBe(
      ARTBOARD_PADDING + 2 * (500 + ARTBOARD_GAP)
    );
  });

  test("boardSize covers pages, gaps, padding and the label row", () => {
    expect(boardSize(3, 100, 50)).toEqual({
      width: 300 + 160 + 240,
      height: 318,
    });
  });

  test("fitBoard centers the board and never zooms past 100%", () => {
    expect(
      fitBoard({ width: 2000, height: 2000 }, { width: 500, height: 400 })
    ).toEqual({
      zoom: 1,
      pan: { x: 750, y: 800 },
    });
    const small = fitBoard(
      { width: 540, height: 1040 },
      { width: 1000, height: 400 }
    );
    expect(small.zoom).toBe(0.5);
    expect(small.pan).toEqual({ x: 20, y: 420 });
  });

  test("fitBoard keeps the minimum zoom for huge boards", () => {
    expect(
      fitBoard({ width: 100, height: 100 }, { width: 1e6, height: 10 }).zoom
    ).toBe(MIN_ZOOM);
  });

  test("wheelZoom steps by 0.08 within the limits", () => {
    expect(wheelZoom(1, 10)).toBeCloseTo(0.92);
    expect(wheelZoom(1, -10)).toBeCloseTo(1.08);
    expect(wheelZoom(MIN_ZOOM, 10)).toBe(MIN_ZOOM);
    expect(wheelZoom(MAX_ZOOM, -10)).toBe(MAX_ZOOM);
  });

  test("panForZoom keeps the point under the pointer still", () => {
    expect(panForZoom({ x: 0, y: 0 }, { x: 100, y: 50 }, 1, 2)).toEqual({
      x: -100,
      y: -50,
    });
    expect(panForZoom({ x: 10, y: 20 }, { x: 10, y: 20 }, 1, 3)).toEqual({
      x: 10,
      y: 20,
    });
  });
});
