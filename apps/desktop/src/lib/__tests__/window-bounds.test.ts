import { describe, expect, test } from "bun:test";
import { type BoundsSource, readWindowBounds } from "@/lib/window-bounds";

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
