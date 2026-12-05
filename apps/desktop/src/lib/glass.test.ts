import { describe, expect, it } from "bun:test";
import { pickGlassMode, SLOW_FRAME_MS } from "./glass";

const frames = (ms: number, count = 60) =>
  Array.from({ length: count }, () => ms);

describe("pickGlassMode", () => {
  it("keeps the glass at a smooth frame rate", () => {
    expect(pickGlassMode(frames(16.7))).toBe("glass");
  });

  it("turns solid when frames are slow", () => {
    expect(pickGlassMode(frames(40))).toBe("solid");
  });

  it("is not swayed by a few long frames", () => {
    const times = [...frames(16.7, 55), 200, 180, 150, 120, 90];
    expect(pickGlassMode(times)).toBe("glass");
  });

  it("keeps the glass when there are too few frames to judge", () => {
    expect(pickGlassMode(frames(80, 5))).toBe("glass");
  });

  it("ignores frame times that are not real numbers", () => {
    const times = [
      ...frames(16.7, 30),
      Number.NaN,
      -1,
      0,
      Number.POSITIVE_INFINITY,
    ];
    expect(pickGlassMode(times)).toBe("glass");
  });

  it("treats exactly the limit as smooth", () => {
    expect(pickGlassMode(frames(SLOW_FRAME_MS))).toBe("glass");
  });
});
