import { describe, expect, test } from "bun:test";
import { nextHudSize } from "@/capture/hud/hud-size";

const toolbar = { wanted: true, anchor: "bottom-center" } as const;

describe("the size of the capture toolbar window", () => {
  test("a hidden window stays hidden when its content gets smaller", () => {
    const shown = nextHudSize({ ...toolbar, width: 620, height: 300 }, "");
    expect(shown).toBe("bottom-center:620x300");
    // The shortcut hides it, and the screenshot preview leaves the content.
    expect(
      nextHudSize({ ...toolbar, wanted: false, width: 620, height: 90 }, shown)
    ).toBe("");
  });

  test("the same size is not sent twice, but again after it was hidden", () => {
    const size = { ...toolbar, width: 620, height: 90 };
    const shown = nextHudSize(size, "");
    expect(nextHudSize(size, shown)).toBe(shown);
    const hidden = nextHudSize({ ...size, wanted: false }, shown);
    expect(nextHudSize(size, hidden)).not.toBe(hidden);
  });

  test("content that is not laid out yet is not sent", () => {
    expect(nextHudSize({ ...toolbar, width: 0, height: 0 }, "")).toBe("");
    expect(nextHudSize({ ...toolbar, width: 0, height: 9 }, "a")).toBe("a");
  });
});
