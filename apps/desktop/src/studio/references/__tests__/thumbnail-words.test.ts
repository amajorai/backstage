import { describe, expect, test } from "bun:test";
import { THUMBNAIL } from "@/studio/presets/edit-style/__tests__/samples";
import {
  describeThumbnail,
  describeThumbnailRule,
  placeWords,
} from "@/studio/references/thumbnail-words";
import type { ThumbnailFinding } from "@/studio/references/types";

const rowOf = (value: Partial<ThumbnailFinding> = {}, confidence = 0.9) =>
  describeThumbnail({
    from: "link",
    found: { value: { ...THUMBNAIL, ...value }, confidence, moments: [] },
  });

describe("a thumbnail in words", () => {
  test("names its words, where they are and how they are drawn", () => {
    const { lines, colours, sureness } = rowOf();
    const all = lines.join("\n");
    expect(all).toContain("3 words at the top left, bold capitals, size 20%");
    expect(all).toContain("with an outline");
    expect(all).toContain("on the right, 40% wide and 80% high");
    // The yellow of the words is in the palette too: it shows once.
    expect(colours).toEqual(["#101828", "#ffd600", "#000000"]);
    expect(sureness).toBe("Sure");
  });

  test("tells nothing in front from nobody looked", () => {
    expect(rowOf({ subject: null }).lines.join()).toContain("No person");
    expect(rowOf({ subject: undefined }).lines.join()).toContain("Not looked");
    expect(rowOf({ text: null }).lines).toContain("No words");
  });

  test("says where something is", () => {
    expect(placeWords({ x: 0.5, y: 0.5 })).toBe("in the middle");
    expect(placeWords({ x: 0.1, y: 0.5 })).toBe("on the left");
    expect(placeWords({ x: 0.9, y: 0.9 })).toBe("at the bottom right");
  });

  test("sums the part of a style up in one line", () => {
    const { colour, text } = THUMBNAIL;
    const line = describeThumbnailRule({ colour, text, subject: null });
    expect(line).toContain("3 words at the top left");
    expect(line).not.toContain("in front");
  });
});
