import { describe, expect, test } from "bun:test";
import { isPageOpenable, NEW_TAB_MENU_PAGES } from "@/lib/page-availability";

describe("page availability", () => {
  test("Sessions and My Channel open in 2.0.10", () => {
    expect(isPageOpenable("ai-projects")).toBe(true);
    expect(isPageOpenable("my-channel")).toBe(true);
  });

  test("the new tab menu offers every page, in order", () => {
    expect(NEW_TAB_MENU_PAGES).toEqual([
      "gallery",
      "ai-generate",
      "ai-projects",
      "my-channel",
      "explore",
      "archive",
      "trash",
      "settings",
    ]);
  });
});
