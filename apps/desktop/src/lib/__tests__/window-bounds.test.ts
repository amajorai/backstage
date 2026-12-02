import { describe, expect, test } from "bun:test";
import {
  type BoundsSource,
  fitSizeToMonitors,
  isReachablePosition,
  isUsableBounds,
  type MonitorRect,
  readWindowBounds,
} from "@/lib/window-bounds";

/**
 * A window on a 150% display whose frame and invisible resize borders make
 * the outer size 24 x 12 physical pixels larger than the inner size. A
 * reader that took the outer size would save 1216 x 808 and the window would
 * grow by that much on every start, since setSize sets the inner size.
 */
const framedWindow = (): BoundsSource & {
  outerSize: () => Promise<{ width: number; height: number }>;
} => ({
  outerPosition: async () => ({ x: 300, y: 150 }),
  innerSize: async () => ({ width: 1800, height: 1200 }),
  outerSize: async () => ({ width: 1824, height: 1212 }),
  scaleFactor: async () => 1.5,
});

describe("window bounds", () => {
  test("are saved as the inner size that setSize restores", async () => {
    const bounds = await readWindowBounds(framedWindow());
    expect(bounds.width).toBe(1200);
    expect(bounds.height).toBe(800);
  });

  test("keep the outer position that setPosition restores, in logical pixels", async () => {
    const bounds = await readWindowBounds(framedWindow());
    expect(bounds.x).toBe(200);
    expect(bounds.y).toBe(100);
  });
});

describe("saved bounds are checked before they are used", () => {
  test("a normal window is usable", () => {
    expect(isUsableBounds({ x: 200, y: 100, width: 1200, height: 800 })).toBe(
      true
    );
  });

  test("a minimized window is not: Windows parks it at -32000 with no size", () => {
    expect(
      isUsableBounds({ x: -32_000, y: -32_000, width: 0, height: 0 })
    ).toBe(false);
  });

  test("a value that is not four finite numbers is not", () => {
    expect(isUsableBounds(undefined)).toBe(false);
    expect(isUsableBounds(null)).toBe(false);
    expect(isUsableBounds("1200x800")).toBe(false);
    expect(isUsableBounds({ x: 0, y: 0, width: 1200 })).toBe(false);
    expect(
      isUsableBounds({ x: Number.NaN, y: 0, width: 1200, height: 800 })
    ).toBe(false);
    expect(
      isUsableBounds({ x: 0, y: 0, width: "1200", height: 800 })
    ).toBe(false);
    expect(
      isUsableBounds({ x: 0, y: 0, width: Number.POSITIVE_INFINITY, height: 800 })
    ).toBe(false);
  });
});

describe("a position is restored only where the window can be reached", () => {
  // A 2560 x 1440 primary display at 100% with a 1920 x 1080 one to its left.
  const primary: MonitorRect = { x: 0, y: 0, width: 2560, height: 1440 };
  const left: MonitorRect = { x: -1920, y: 0, width: 1920, height: 1080 };
  const bounds = (x: number, y: number) => ({
    x,
    y,
    width: 1200,
    height: 800,
  });

  test("on the primary display", () => {
    expect(isReachablePosition(bounds(200, 100), 1, [primary, left])).toBe(
      true
    );
  });

  test("on a second display at negative coordinates", () => {
    expect(isReachablePosition(bounds(-1500, 100), 1, [primary, left])).toBe(
      true
    );
  });

  test("not on a display that is no longer plugged in", () => {
    expect(isReachablePosition(bounds(-1500, 100), 1, [primary])).toBe(false);
  });

  test("not with no display reported at all", () => {
    expect(isReachablePosition(bounds(200, 100), 1, [])).toBe(false);
  });

  test("not when only a sliver of the top strip is left on screen", () => {
    // 50 px of the window's width remain on the primary display
    expect(isReachablePosition(bounds(2510, 100), 1, [primary])).toBe(false);
    // the top strip is below the bottom edge
    expect(isReachablePosition(bounds(200, 1436), 1, [primary])).toBe(false);
    // the top strip is above the top edge; the body below it cannot be dragged
    expect(isReachablePosition(bounds(200, -300), 1, [primary])).toBe(false);
  });

  test("a maximized window, which sits a few pixels above and left of the display", () => {
    expect(
      isReachablePosition(
        { x: -8, y: -8, width: 2576, height: 1400 },
        1,
        [primary]
      )
    ).toBe(true);
  });

  test("in physical pixels at the window's scale factor", () => {
    // 2000 logical at 150% is 3000 physical: past the right edge of the display
    expect(isReachablePosition(bounds(2000, 100), 1.5, [primary])).toBe(false);
    // the same logical position at 100% is on the display
    expect(isReachablePosition(bounds(2000, 100), 1, [primary])).toBe(true);
  });
});

describe("a restored size fits on the biggest monitor", () => {
  const laptop: MonitorRect = { x: 0, y: 0, width: 1920, height: 1080 };
  const wide: MonitorRect = { x: 1920, y: 0, width: 3440, height: 1440 };
  const bounds = (width: number, height: number) => ({
    x: 100,
    y: 100,
    width,
    height,
  });

  test("a size that fits is kept", () => {
    expect(fitSizeToMonitors(bounds(1200, 800), 1, [laptop])).toEqual({
      width: 1200,
      height: 800,
    });
  });

  test("a huge saved size is cut to the monitor", () => {
    expect(fitSizeToMonitors(bounds(90_000, 50_000), 1, [laptop])).toEqual({
      width: 1920,
      height: 1080,
    });
  });

  test("the biggest monitor sets the limit, in logical pixels", () => {
    expect(
      fitSizeToMonitors(bounds(5000, 5000), 2, [laptop, wide])
    ).toEqual({ width: 1720, height: 720 });
  });

  test("with no monitor reported the size is kept", () => {
    expect(fitSizeToMonitors(bounds(5000, 5000), 1, [])).toEqual({
      width: 5000,
      height: 5000,
    });
  });
});
