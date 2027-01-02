import { describe, expect, test } from "bun:test";
import { videoOf } from "@/studio/presets/edit-style/__tests__/samples";
import { buildEditStyle } from "@/studio/presets/edit-style/build";
import { stylesWithPart, takePart } from "@/studio/presets/edit-style/mix";
import type { EditStyle } from "@/studio/presets/edit-style/types";

const calm = buildEditStyle("calm", [
  videoOf("a", { pace: { cutsPerMinute: 4 }, captions: null, titles: [] }),
]);
const fast = buildEditStyle("fast", [
  videoOf("b", { pace: { cutsPerMinute: 40 }, loudness: -12 }),
]);

const preset = (id: string, value: EditStyle) => ({
  id,
  name: id,
  value,
  createdAt: "2027-01-02T00:00:00Z",
  updatedAt: "2027-01-02T00:00:00Z",
});

describe("a part of another style", () => {
  test("comes over whole, and nothing else changes", () => {
    if (!fast.pace) {
      throw new Error("no pace");
    }
    const mixed = takePart(calm, "pace", {
      ...fast,
      pace: { ...fast.pace, on: false },
    });
    expect(mixed.pace).toEqual({ ...fast.pace, on: true, changed: true });
    expect(mixed.pace?.value).not.toBe(fast.pace.value);
    expect({ ...mixed, pace: null }).toEqual({ ...calm, pace: null });
  });

  test("can be one the style did not have", () => {
    expect(calm.captions).toBeNull();
    const mixed = takePart(calm, "captions", fast);
    expect(mixed.captions?.value).toEqual(fast.captions?.value);
    expect(takePart(calm, "sound", fast).sound?.value.loudness).toBe(-12);
  });

  test("changes nothing when the other style has none", () => {
    expect(takePart(fast, "captions", calm)).toBe(fast);
  });

  test("is offered from the styles that have it", () => {
    const styles = [preset("calm", calm), preset("fast", fast)];
    const ids = (part: "pace" | "sound", except: string) =>
      stylesWithPart(styles, part, except).map(({ id }) => id);
    expect(ids("pace", "calm")).toEqual(["fast"]);
    expect(ids("sound", "calm")).toEqual(["fast"]);
    expect(ids("sound", "fast")).toEqual([]);
  });
});
