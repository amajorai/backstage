/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { removedPageRedirects, removedPages } from "../removed-pages.mjs";

/*
 * Every removed docs page redirects to a page that exists, no removed page is
 * still on disk (a live page behind a redirect could never be read), no
 * redirect leads to another redirect, and no meta.json still lists one.
 */
const CONTENT_DIR = join(import.meta.dir, "..", "content", "docs");
const DOCS_PREFIX = /^\/docs\/?/;

function pageFile(url: string): string[] {
  const slug = url.replace(DOCS_PREFIX, "");
  return slug
    ? [join(CONTENT_DIR, `${slug}.mdx`), join(CONTENT_DIR, slug, "index.mdx")]
    : [join(CONTENT_DIR, "index.mdx")];
}

const isPage = (url: string) => pageFile(url).some((file) => existsSync(file));

describe("removed pages", () => {
  for (const [source, destination] of removedPages) {
    test(`${source} is gone and ${destination} exists`, () => {
      expect(isPage(source)).toBe(false);
      expect(isPage(destination)).toBe(true);
    });
  }

  test("each old address is listed once", () => {
    const sources = removedPages.map(([source]) => source);
    expect(new Set(sources).size).toBe(sources.length);
  });

  test("no redirect points at another redirect", () => {
    const sources = new Set(removedPages.map(([source]) => source));
    for (const [, destination] of removedPages) {
      expect(sources.has(destination)).toBe(false);
    }
  });

  test("the developers folder is gone from the sidebar", () => {
    expect(existsSync(join(CONTENT_DIR, "developers"))).toBe(false);
    const root = readFileSync(join(CONTENT_DIR, "meta.json"), "utf8");
    expect(JSON.parse(root).pages).not.toContain("developers");
  });

  test("the page and its Markdown copy both redirect, permanently", () => {
    const redirects = removedPageRedirects();
    expect(redirects).toHaveLength(removedPages.length * 2);
    for (const [source, destination] of removedPages) {
      expect(redirects).toContainEqual({
        destination,
        permanent: true,
        source,
      });
      expect(redirects).toContainEqual({
        destination: `${destination}.md`,
        permanent: true,
        source: `${source}.md`,
      });
    }
  });
});
