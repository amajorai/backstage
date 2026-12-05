import { describe, expect, test } from "bun:test";
import {
  intersectRect,
  isDrag,
  labelPosition,
  placeNearCursor,
  rectFromPoints,
  sizeLabel,
  toCssRect,
  toolbarPosition,
  toPhysicalRect,
  viewportOf,
  windowAt,
  windowsOnDisplay,
} from "@/capture/overlay/geometry";
import type { CaptureDisplay, CaptureWindow } from "@/studio/lib/native";

const display = (patch: Partial<CaptureDisplay> = {}): CaptureDisplay => ({
  id: "d2",
  name: "Display 2",
  x: 2560,
  y: 0,
  width: 3840,
  height: 2160,
  scaleFactor: 2,
  isPrimary: false,
  ...patch,
});

const win = (
  id: string,
  x: number,
  y: number,
  width: number,
  height: number
): CaptureWindow => ({
  id,
  title: `Window ${id}`,
  appName: "App",
  x,
  y,
  width,
  height,
  displayId: "d2",
});

describe("rectangles", () => {
  test("a rect from two corners in any order", () => {
    expect(rectFromPoints({ x: 50, y: 80 }, { x: 10, y: 20 })).toEqual({
      x: 10,
      y: 20,
      width: 40,
      height: 60,
    });
  });

  test("the part inside the bounds, empty when outside", () => {
    const bounds = { x: 0, y: 0, width: 100, height: 100 };
    expect(
      intersectRect({ x: -10, y: 90, width: 50, height: 50 }, bounds)
    ).toEqual({ x: 0, y: 90, width: 40, height: 10 });
    expect(
      intersectRect({ x: 200, y: 0, width: 10, height: 10 }, bounds).width
    ).toBe(0);
  });

  test("a move under four CSS px is a click", () => {
    expect(isDrag({ x: 10, y: 10 }, { x: 12, y: 12 })).toBe(false);
    expect(isDrag({ x: 10, y: 10 }, { x: 14, y: 10 })).toBe(true);
  });
});

describe("physical and CSS pixels", () => {
  test("the viewport is the display divided by its scale", () => {
    expect(viewportOf(display(), 2)).toEqual({
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
    });
  });

  test("CSS px to whole physical px, rounding edges and staying inside", () => {
    expect(
      toPhysicalRect({ x: 10.3, y: 5.2, width: 100.4, height: 50 }, 1.5, {
        width: 1000,
        height: 1000,
      })
    ).toEqual({ x: 15, y: 8, width: 151, height: 75 });
    expect(
      toPhysicalRect({ x: -5, y: 900, width: 50, height: 200 }, 1, {
        width: 1000,
        height: 1000,
      })
    ).toEqual({ x: 0, y: 900, width: 45, height: 100 });
  });

  test("physical px back to CSS px", () => {
    expect(toCssRect({ x: 200, y: 100, width: 1280, height: 720 }, 2)).toEqual({
      x: 100,
      y: 50,
      width: 640,
      height: 360,
    });
  });

  test("1280 × 720", () => {
    expect(sizeLabel({ width: 1280, height: 720.4 })).toBe("1280 × 720");
  });
});

describe("windows on the overlay", () => {
  const windows = [
    win("top", 2560 + 200, 100, 800, 600),
    win("under", 2560 + 100, 0, 2000, 1400),
    win("other-display", 0, 0, 1000, 800),
    win("half-off", 2560 + 3600, 2000, 800, 800),
  ];

  test("windows are moved to the display, scaled and cut to it", () => {
    const local = windowsOnDisplay(windows, display(), 2);
    expect(local.map((entry) => entry.id)).toEqual([
      "top",
      "under",
      "half-off",
    ]);
    expect(local[0]?.rect).toEqual({ x: 100, y: 50, width: 400, height: 300 });
    expect(local[2]?.rect).toEqual({
      x: 1800,
      y: 1000,
      width: 120,
      height: 80,
    });
  });

  test("the hit test takes the top-most window, null over the desktop", () => {
    const local = windowsOnDisplay(windows, display(), 2);
    expect(windowAt(local, { x: 150, y: 100 })?.id).toBe("top");
    expect(windowAt(local, { x: 60, y: 600 })?.id).toBe("under");
    expect(windowAt(local, { x: 10, y: 1000 })).toBeNull();
  });
});

describe("placing labels and boxes", () => {
  const viewport = { width: 1000, height: 800 };

  test("the loupe sits below right of the cursor, flipped near the edges", () => {
    const size = { width: 120, height: 142 };
    expect(placeNearCursor({ x: 100, y: 100 }, size, viewport)).toEqual({
      x: 120,
      y: 120,
    });
    expect(placeNearCursor({ x: 950, y: 780 }, size, viewport)).toEqual({
      x: 810,
      y: 618,
    });
  });

  test("the size tag goes above the selection, inside it at the top edge", () => {
    const tag = { width: 132, height: 26 };
    expect(
      labelPosition({ x: 50, y: 200, width: 300, height: 100 }, tag, viewport)
    ).toEqual({ x: 50, y: 166 });
    expect(
      labelPosition({ x: 950, y: 10, width: 40, height: 100 }, tag, viewport)
    ).toEqual({ x: 868, y: 18 });
  });

  test("the button bar goes below the area, else above, else inside", () => {
    const bar = { width: 200, height: 48 };
    expect(
      toolbarPosition(
        { x: 100, y: 100, width: 400, height: 300 },
        bar,
        viewport
      )
    ).toEqual({ x: 200, y: 412 });
    expect(
      toolbarPosition(
        { x: 100, y: 500, width: 400, height: 280 },
        bar,
        viewport
      )
    ).toEqual({ x: 200, y: 440 });
    expect(
      toolbarPosition({ x: 0, y: 0, width: 1000, height: 800 }, bar, viewport)
    ).toEqual({ x: 400, y: 740 });
  });
});
