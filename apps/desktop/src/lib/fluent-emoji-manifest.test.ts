import { describe, expect, test } from "bun:test";
import {
  fluentEmojiCategories,
  getAllFluentEmojis,
  getFluentEmojiUrl,
} from "./fluent-emoji-manifest";

describe("fluent emoji manifest table", () => {
  test("parses every category into trimmed, non-empty names", () => {
    expect(fluentEmojiCategories.map((c) => c.name)).toEqual([
      "Smilies",
      "Hand Gestures",
      "Animals",
      "Food",
      "Activities",
      "Travel & Places",
      "Objects",
      "Symbols",
    ]);
    for (const category of fluentEmojiCategories) {
      for (const emoji of category.emojis) {
        expect(emoji).toBe(emoji.trim());
        expect(emoji).not.toBe("");
        expect(emoji).not.toContain("|");
      }
    }
    expect(fluentEmojiCategories[0]?.emojis.slice(0, 2)).toEqual([
      "Grinning Face",
      "Grinning Face with Big Eyes",
    ]);
    expect(fluentEmojiCategories.at(-1)?.emojis.at(-1)).toBe("Trade Mark");
  });

  test("flattens all emojis with their category and folder", () => {
    const all = getAllFluentEmojis();
    expect(all).toHaveLength(630);
    expect(all.find((e) => e.name === "Waving Hand")).toEqual({
      name: "Waving Hand",
      category: "Hand Gestures",
      folder: "Hand gestures",
    });
  });

  test("builds an encoded CDN url", () => {
    expect(getFluentEmojiUrl("Travel and places", "Hot Face")).toBe(
      "https://raw.githubusercontent.com/Tarikul-Islam-Anik/Animated-Fluent-Emojis/master/Emojis/Travel%20and%20places/Hot%20Face.png"
    );
  });
});
