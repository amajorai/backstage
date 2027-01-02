import { describe, expect, test } from "bun:test";
import { isPageOpenable, NEW_TAB_MENU_PAGES } from "@/lib/page-availability";

describe("page availability", () => {
  test("Sessions, Styles and My Channel open", () => {
    expect(isPageOpenable("ai-projects")).toBe(true);
    expect(isPageOpenable("styles")).toBe(true);
    expect(isPageOpenable("my-channel")).toBe(true);
  });

  test("the new tab menu offers every page, in order", () => {
    expect(NEW_TAB_MENU_PAGES).toEqual([
      "gallery",
      "ai-generate",
      "ai-projects",
      "styles",
      "my-channel",
      "explore",
      "archive",
      "trash",
      "settings",
    ]);
  });
});
