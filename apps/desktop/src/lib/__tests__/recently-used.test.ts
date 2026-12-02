import { afterEach, describe, expect, test } from "bun:test";
import { installFakeBrowser } from "@/test-support/fake-browser";

const browser = installFakeBrowser();
const {
  addRecentIcon,
  addRecentLogo,
  getRecentIcons,
  getRecentLogos,
} = await import("@/lib/recently-used");

afterEach(() => {
  browser.reset();
});

describe("recent icons", () => {
  test("newest first, one entry per name and library", () => {
    addRecentIcon({ name: "star", library: "lucide" });
    addRecentIcon({ name: "star", library: "huge" });
    addRecentIcon({ name: "heart", library: "lucide" });
    addRecentIcon({ name: "star", library: "lucide", folder: "a" });

    expect(getRecentIcons()).toEqual([
      { name: "star", library: "lucide", folder: "a" },
      { name: "heart", library: "lucide" },
      { name: "star", library: "huge" },
    ]);
  });

  test("keeps the 20 newest", () => {
    for (let i = 0; i < 25; i++) {
      addRecentIcon({ name: `icon-${i}`, library: "fluent" });
    }
    const names = getRecentIcons().map((i) => i.name);
    expect(names).toHaveLength(20);
    expect(names[0]).toBe("icon-24");
    expect(names.at(-1)).toBe("icon-5");
  });
});

describe("recent logos", () => {
  test("icon and wordmark of one logo are two entries; no kind is icon", () => {
    addRecentLogo({ id: 1, title: "Bun", route: "/bun.svg" });
    addRecentLogo({ id: 1, title: "Bun", route: "/bun-w.svg", kind: "wordmark" });
    addRecentLogo({ id: 1, title: "Bun", route: "/bun.svg", kind: "icon" });

    expect(getRecentLogos()).toEqual([
      { id: 1, title: "Bun", route: "/bun.svg", kind: "icon" },
      { id: 1, title: "Bun", route: "/bun-w.svg", kind: "wordmark" },
    ]);
  });
});

describe("saved data that cannot be read", () => {
  test("damaged JSON reads as empty and is replaced on the next add", () => {
    browser.storage.set("ypub-recent-icons", "{ not json");
    expect(getRecentIcons()).toEqual([]);
    addRecentIcon({ name: "a", library: "lucide" });
    expect(getRecentIcons()).toEqual([{ name: "a", library: "lucide" }]);
  });

  test("a value that is not a list reads as empty (regression)", () => {
    browser.storage.set("ypub-recent-icons", '{"name":"star"}');
    browser.storage.set("ypub-recent-logos", "42");
    expect(getRecentIcons()).toEqual([]);
    expect(getRecentLogos()).toEqual([]);
    expect(() =>
      addRecentIcon({ name: "a", library: "lucide" })
    ).not.toThrow();
    expect(() => addRecentLogo({ id: 2, title: "B", route: "/b" })).not.toThrow();
  });

  test("empty entries in the list are dropped (regression)", () => {
    browser.storage.set(
      "ypub-recent-logos",
      JSON.stringify([null, 3, { id: 1, title: "A", route: "/a" }])
    );
    expect(getRecentLogos()).toEqual([{ id: 1, title: "A", route: "/a" }]);
    addRecentLogo({ id: 2, title: "B", route: "/b" });
    expect(getRecentLogos().map((l) => l.id)).toEqual([2, 1]);
  });

  test("a full storage keeps the app running", () => {
    browser.storageThrows = true;
    expect(() => addRecentIcon({ name: "a", library: "huge" })).not.toThrow();
    expect(getRecentIcons()).toEqual([]);
  });
});
