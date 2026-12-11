import { describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

mock.module("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ startDragging: async () => undefined }),
}));

const { BACKDROP_SLOTS } = await import("../use-dialog-window-drag");

const css = readFileSync(
  join(import.meta.dir, "..", "..", "index.css"),
  "utf8"
);

/** The `:root:has(...)` rule that drops the tab bar under a backdrop. */
const headerDropRule = (): string => {
  const start = css.indexOf(":root:has(");
  const end = css.indexOf("{", start);
  expect(start).toBeGreaterThan(-1);
  return css.slice(start, end);
};

describe("window-wide backdrops", () => {
  test("a drawer dims the tab bar and header like a dialog", () => {
    expect(BACKDROP_SLOTS).toContain("drawer-overlay");
  });

  test("every backdrop that moves the window also drops the header", () => {
    const rule = headerDropRule();
    for (const slot of BACKDROP_SLOTS) {
      expect(rule).toContain(`[data-slot="${slot}"]`);
    }
    expect(rule).toContain(".bs-tab-bar");
    expect(rule).toContain(".bs-over-drag");
  });
});
