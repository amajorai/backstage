import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import path from "node:path";
import { COMMITTED_DATES } from "./page-dates";
import { SITE_PAGES, sitePage } from "./site-pages";

const appDir = path.join(import.meta.dir, "..", "..");
const ACCOUNT = [
  "/dashboard",
  "/forgot-password",
  "/login",
  "/reset-password",
  "/social",
  "/success",
];

describe("public pages", () => {
  test("each one has a page file and real sources", () => {
    for (const page of SITE_PAGES) {
      const route = page.path === "/" ? "" : page.path;
      expect(existsSync(path.join(appDir, "src/app", route, "page.tsx"))).toBe(
        true
      );
      for (const source of page.sources) {
        expect(existsSync(path.join(appDir, source))).toBe(true);
      }
    }
  });

  test("no account page or API route is public", () => {
    for (const page of SITE_PAGES) {
      expect(ACCOUNT).not.toContain(page.path);
      expect(page.path.startsWith("/api")).toBe(false);
    }
  });

  test("titles and descriptions are unique and filled in", () => {
    const titles = new Set(SITE_PAGES.map((page) => page.title));
    const descriptions = new Set(SITE_PAGES.map((page) => page.description));
    expect(titles.size).toBe(SITE_PAGES.length);
    expect(descriptions.size).toBe(SITE_PAGES.length);
    for (const page of SITE_PAGES) {
      expect(page.description.length).toBeGreaterThan(50);
    }
  });

  test("each one has a committed date", () => {
    for (const page of SITE_PAGES) {
      expect(Date.parse(COMMITTED_DATES[page.path] ?? "")).not.toBeNaN();
    }
  });

  test("sitePage finds a page and refuses an unknown one", () => {
    expect(sitePage("/brand").name).toBe("Brand kit");
    expect(() => sitePage("/nope" as "/brand")).toThrow();
  });
});
