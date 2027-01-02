import { describe, expect, test } from "bun:test";
import { videoOf } from "@/studio/presets/edit-style/__tests__/samples";
import { buildEditStyle } from "@/studio/presets/edit-style/build";
import { changedParts, refineStyle } from "@/studio/presets/edit-style/refine";
import type { EditStyle } from "@/studio/presets/edit-style/types";

const before = buildEditStyle("liked", [videoOf("a")]);
const fresh = buildEditStyle("liked", [
  videoOf("b", {
    pace: { cutsPerMinute: 30 },
    captions: { size: 0.05 },
    zooms: {},
  }),
]);

const withHand = (): EditStyle => {
  if (!(before.pace && before.captions)) {
    throw new Error("a part is missing");
  }
  return {
    ...before,
    pace: {
      ...before.pace,
      value: { ...before.pace.value, cutsPerMinute: 7 },
      changed: true,
    },
    captions: { ...before.captions, on: false },
  };
};

describe("a style updated from its videos", () => {
  test("keeps what was changed by hand", () => {
    const { style, updated, kept } = refineStyle(withHand(), fresh, {
      replaceChanged: false,
    });
    expect(style.pace?.value.cutsPerMinute).toBe(7);
    expect(style.captions?.value).toEqual(fresh.captions?.value);
    expect(kept).toEqual(["pace"]);
    expect(updated).toEqual(["captions", "zooms"]);
    expect(changedParts(style)).toEqual(["pace"]);
  });

  test("takes everything when the user says so", () => {
    const { style, kept } = refineStyle(withHand(), fresh, {
      replaceChanged: true,
    });
    expect(style.pace?.value.cutsPerMinute).toBe(30);
    expect(kept).toEqual([]);
    expect(changedParts(style)).toEqual([]);
  });

  test("leaves a part off that was off, and a new part starts on", () => {
    const { style } = refineStyle(withHand(), fresh, { replaceChanged: true });
    expect(style.captions?.on).toBe(false);
    expect(style.zooms?.on).toBe(true);
  });

  test("keeps a part the videos say nothing about", () => {
    const bare = { ...fresh, titles: null, layout: null };
    const { style } = refineStyle(before, bare, { replaceChanged: true });
    expect(style.titles).toEqual(before.titles);
    expect(style.layout).toEqual(before.layout);
  });

  test("updates nothing when the videos say the same", () => {
    const { style, updated } = refineStyle(before, before, {
      replaceChanged: false,
    });
    expect(updated).toEqual([]);
    expect(style).toEqual(before);
  });
});
