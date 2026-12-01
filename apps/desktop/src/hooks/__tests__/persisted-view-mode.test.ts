import { afterEach, describe, expect, test } from "bun:test";
import { installFakeBrowser } from "@/test-support/fake-browser";

const browser = installFakeBrowser();
const { readViewMode, saveViewMode } = await import(
  "@/hooks/use-persisted-view-mode"
);

afterEach(() => browser.reset());

describe("readViewMode", () => {
  test("nothing saved gives the page's default", () => {
    expect(readViewMode("gallery-view", "4")).toBe("4");
  });

  test("a saved mode comes back", () => {
    for (const mode of ["3", "4", "5", "row"] as const) {
      browser.storage.set("gallery-view", mode);
      expect(readViewMode("gallery-view", "4")).toBe(mode);
    }
  });

  test("a value that is not a mode (an old or edited one) gives the default", () => {
    browser.storage.set("gallery-view", "6");
    expect(readViewMode("gallery-view", "row")).toBe("row");
    browser.storage.set("gallery-view", "");
    expect(readViewMode("gallery-view", "row")).toBe("row");
  });

  test("each page reads its own key", () => {
    browser.storage.set("explore-view", "row");
    expect(readViewMode("gallery-view", "4")).toBe("4");
    expect(readViewMode("explore-view", "4")).toBe("row");
  });

  test("storage that cannot be read gives the default", () => {
    const storage = globalThis.localStorage as { getItem: unknown };
    const getItem = storage.getItem;
    storage.getItem = () => {
      throw new Error("SecurityError");
    };
    try {
      expect(readViewMode("gallery-view", "5")).toBe("5");
    } finally {
      storage.getItem = getItem;
    }
  });
});

describe("saveViewMode", () => {
  test("saves under the page's key, read back on the next start", () => {
    saveViewMode("trash-view", "row");
    expect(browser.storage.get("trash-view")).toBe("row");
    expect(readViewMode("trash-view", "4")).toBe("row");
  });

  test("regression: a full storage does not throw, so the grid still switches", () => {
    browser.storageThrows = true;
    expect(() => saveViewMode("gallery-view", "row")).not.toThrow();
    expect(browser.storage.has("gallery-view")).toBe(false);
  });
});
