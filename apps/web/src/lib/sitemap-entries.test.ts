import { describe, expect, test } from "bun:test";
import { latestDate, pageDate, stalePages } from "./page-dates";
import { SITE_PAGES } from "./site-pages";
import { sitemapEntries } from "./sitemap-entries";

const ORIGIN = "https://example.test";
const DATES = {
  "/": "2026-12-09T17:23:59+08:00",
  "/download": "2026-12-01T00:00:00Z",
  "/privacy": "2026-12-05T19:41:29+08:00",
  "/credits": "2026-12-02T21:40:53+08:00",
};

describe("sitemapEntries", () => {
  test("lists every public page once, with absolute addresses", () => {
    const entries = sitemapEntries(ORIGIN, undefined, DATES);
    expect(entries.map((entry) => entry.url)).toEqual(
      SITE_PAGES.map((page) =>
        page.path === "/" ? ORIGIN : `${ORIGIN}${page.path}`
      )
    );
  });

  test("dates come from the committed dates, never the build time", () => {
    const entries = sitemapEntries(ORIGIN, undefined, DATES);
    const home = entries.find((entry) => entry.url === ORIGIN);
    expect(home?.lastModified).toEqual(new Date(DATES["/"]));
    const brand = entries.find((entry) => entry.url === `${ORIGIN}/brand`);
    expect(brand && "lastModified" in brand).toBe(false);
  });

  test("the download page takes the newer of its change and the release", () => {
    const newer = new Date("2026-12-08T10:00:00Z");
    const older = new Date("2026-11-01T10:00:00Z");
    const download = (released?: Date) =>
      sitemapEntries(ORIGIN, released, DATES).find(
        (entry) => entry.url === `${ORIGIN}/download`
      )?.lastModified;
    expect(download(newer)).toEqual(newer);
    expect(download(older)).toEqual(new Date(DATES["/download"]));
    expect(download()).toEqual(new Date(DATES["/download"]));
  });
});

describe("page dates", () => {
  test("pageDate reads a good date and skips a bad or missing one", () => {
    expect(pageDate("/", DATES)).toEqual(new Date(DATES["/"]));
    expect(pageDate("/brand", DATES)).toBeUndefined();
    expect(pageDate("/brand", { "/brand": "not a date" })).toBeUndefined();
  });

  test("latestDate picks the later date and ignores missing ones", () => {
    const a = new Date("2026-01-01T00:00:00Z");
    const b = new Date("2026-02-01T00:00:00Z");
    expect(latestDate(a, undefined, b)).toEqual(b);
    expect(latestDate(undefined)).toBeUndefined();
  });

  test("stalePages flags missing, extra and moved dates only", () => {
    const git = {
      "/": "2026-12-09T10:00:00Z",
      "/brand": "2026-12-07T00:00:00Z",
    };
    expect(stalePages(git, git)).toEqual([]);
    expect(
      stalePages(git, { "/": "2026-12-09T10:20:00Z", "/brand": git["/brand"] })
    ).toEqual([]);
    expect(stalePages(git, { "/": "2026-12-01T00:00:00Z" })).toEqual([
      "/",
      "/brand",
    ]);
  });
});
