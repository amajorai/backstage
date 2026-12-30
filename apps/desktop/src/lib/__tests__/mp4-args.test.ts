import { describe, expect, test } from "bun:test";
import { mp4Args } from "@/lib/mp4-args";

const sizeOf = (width: number, height: number) => {
  const args = mp4Args("in-%05d.png", "out.mp4", { width, height, fps: 15 });
  return args[args.indexOf("-s") + 1];
};

describe("mp4Args", () => {
  test("an odd width or height is rounded down to an even one", () => {
    // libx264 with yuv420p stops with "width not divisible by 2"
    expect(sizeOf(1081, 1351)).toBe("1080x1350");
    expect(sizeOf(1920, 1081)).toBe("1920x1080");
    expect(sizeOf(1, 1)).toBe("2x2");
  });

  test("an even size stays as it is", () => {
    expect(sizeOf(1920, 1080)).toBe("1920x1080");
  });

  test("reads the frames and writes the file it was given", () => {
    const args = mp4Args("in-%05d.png", "out.mp4", {
      width: 2,
      height: 2,
      fps: 24,
    });
    expect(args.slice(0, 4)).toEqual(["-framerate", "24", "-i", "in-%05d.png"]);
    expect(args.at(-1)).toBe("out.mp4");
  });
});
