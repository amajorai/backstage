import { describe, expect, test } from "bun:test";
import {
  autoTitleFor,
  DEFAULT_SESSION_NAME,
  titleFromPrompt,
} from "@/lib/ai-project-title";

describe("titleFromPrompt", () => {
  test("uses the first line, tidied and capitalised", () => {
    expect(titleFromPrompt("  a robot   cooking\tpancakes.\nmore detail")).toBe(
      "A robot cooking pancakes"
    );
  });

  test("cuts a long prompt at a word", () => {
    const title = titleFromPrompt(
      "a very bold youtube thumbnail of a robot chef flipping pancakes in a neon kitchen"
    );
    expect(title).toBe("A very bold youtube thumbnail of a robot chef");
    expect(title.length).toBeLessThanOrEqual(48);
  });

  test("cuts one long word at the limit", () => {
    expect(titleFromPrompt("x".repeat(80))).toHaveLength(48);
  });

  test("an empty prompt gives no title", () => {
    expect(titleFromPrompt("  \n ")).toBe("");
  });
});

describe("autoTitleFor", () => {
  test("names a session still on the default name", () => {
    expect(autoTitleFor(DEFAULT_SESSION_NAME, "a cat")).toBe("A cat");
  });

  test("keeps a name the user gave, and the default for an empty prompt", () => {
    expect(autoTitleFor("My launch", "a cat")).toBeNull();
    expect(autoTitleFor(DEFAULT_SESSION_NAME, "   ")).toBeNull();
  });
});
