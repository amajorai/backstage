import { describe, expect, test } from "bun:test";
import {
  animationDuration,
  frameAt,
  STILL_DURATION_MS,
} from "@/lib/export-animation";
import { NEW_LAYER } from "@/stores/editor-store/page-layers";
import type { AnimatedImageLayer } from "@/stores/use-editor-store";

const animated = (
  frames: string[],
  delays: number[],
  changes: Partial<AnimatedImageLayer> = {}
): AnimatedImageLayer => ({
  ...NEW_LAYER,
  id: frames.join(""),
  type: "animated-image",
  name: "Emoji",
  frames,
  delays,
  currentFrame: 0,
  width: 10,
  height: 10,
  cornerRadius: 0,
  ...changes,
});

const SHORT = animated(["a", "b"], [100, 100]);
const LONG = animated(["1", "2", "3"], [200, 200, 200]);

describe("frames of an animated export", () => {
  test("a picture shorter than the file keeps playing", () => {
    // Before, it showed one frame per whole loop: a, b, b, b, a, a
    expect(
      [0, 100, 200, 300, 400, 500].map((time) => frameAt(SHORT, time))
    ).toEqual(["a", "b", "a", "b", "a", "b"]);
  });

  test("a picture without delays stays on its first frame", () => {
    expect(frameAt(animated(["a", "b"], [0, 0]), 700)).toBe("a");
  });

  test("the file is as long as the longest picture, in any order", () => {
    expect(animationDuration([SHORT, LONG])).toBe(600);
    expect(animationDuration([LONG, SHORT])).toBe(600);
  });

  test("a hidden picture does not set the length", () => {
    const hidden = { ...LONG, visible: false };
    expect(animationDuration([hidden, SHORT])).toBe(200);
    expect(animationDuration([hidden])).toBe(STILL_DURATION_MS);
  });
});
