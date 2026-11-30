import { describe, expect, test } from "bun:test";
import { spiralFastData, spiralSlowData } from "./spiral-loader-data";

type Animation = typeof spiralFastData;

function trimPaths(animation: Animation) {
  const shape = animation.layers[0]?.shapes.find((s) => s.ty === "tm");
  const { e: end, s: start } = shape ?? {};
  if (!(end && start)) {
    throw new Error("trim paths shape missing");
  }
  return { e: end, s: start };
}

describe("spiral loader animations", () => {
  test("fast and slow phases share the path and differ in length", () => {
    expect(spiralFastData.nm).toBe("spiral2");
    expect(spiralSlowData.nm).toBe("spiral1");
    expect(spiralFastData.op).toBe(30);
    expect(spiralSlowData.op).toBe(60);
    expect(spiralFastData.layers[0]?.op).toBe(30);
    expect(spiralSlowData.layers[0]?.op).toBe(60);
    expect(spiralFastData.layers[0]?.shapes[0]).toEqual(
      spiralSlowData.layers[0]?.shapes[0]
    );
  });

  test("keyframes end on the last frame of each phase", () => {
    expect(trimPaths(spiralFastData).e.k[1]).toEqual({ s: [77], t: 29 });
    expect(trimPaths(spiralSlowData).s.k[1]).toEqual({ s: [57], t: 59 });
    expect(spiralSlowData.layers[0]?.ks.p.k[1]).toEqual({
      s: [4, 8, 0],
      t: 59,
    });
  });

  test("each phase keeps its own trim easing", () => {
    expect(trimPaths(spiralFastData).e.k[0]).toEqual({
      o: { x: 0.341, y: 0.488 },
      i: { x: 0.269, y: 0.75 },
      s: [44],
      t: 0,
    });
    expect(trimPaths(spiralSlowData).s.k[0]).toEqual({
      o: { x: 0.32, y: 0.313 },
      i: { x: 0.826, y: 0.143 },
      s: [23],
      t: 0,
    });
  });
});
