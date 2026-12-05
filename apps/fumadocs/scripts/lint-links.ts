/// <reference types="bun" />
/*
 * Broken-link check for the Backstage docs, as in Ryu's and Renown's docs: every link in
 * every written page must land on a real page, and an #anchor on a real
 * heading. Run: bun run lint:links. Exits non-zero when a link is broken.
 *
 * It reads content/docs straight from disk (page URL = file path), so it needs
 * no bundler and runs the same on Windows and Linux.
 */
import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

import { frontmatter } from "fumadocs-core/content/md/frontmatter";
import { getTableOfContents } from "fumadocs-core/content/toc";
import {
  type FileObject,
  printErrors,
  type ScanResult,
  validateFiles,
} from "next-validate-link";
import remarkGfm from "remark-gfm";

const contentDir = join(import.meta.dir, "..", "content", "docs");

async function listMdx(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        return listMdx(full);
      }
      return entry.name.endsWith(".mdx") ? [full] : [];
    })
  );
  return nested.flat();
}

const MDX_EXTENSION = /\.mdx$/;

function slugsOf(file: string): string[] {
  const parts = relative(contentDir, file)
    .replace(MDX_EXTENSION, "")
    .split(sep);
  return parts.at(-1) === "index" ? parts.slice(0, -1) : parts;
}

const files = await listMdx(contentDir);
const pages = await Promise.all(
  files.map(async (path) => {
    const { content } = frontmatter(await readFile(path, "utf8"));
    const slugs = slugsOf(path);
    const toc = await getTableOfContents(content, [remarkGfm]);
    return {
      content,
      hashes: toc.map((item) => item.url.slice(1)),
      path,
      slugs,
      url: `/docs${slugs.length ? `/${slugs.join("/")}` : ""}`,
    };
  })
);

// Every page and its heading anchors. Built by hand instead of scanURLs(),
// which splits route paths with the OS separator and so misses the docs
// route on Windows.
const scanned: ScanResult = {
  fallbackUrls: [],
  urls: new Map(pages.map((page) => [page.url, { hashes: page.hashes }])),
};
for (const route of ["/", "/llms.txt", "/llms-full.txt", "/sitemap.xml"]) {
  scanned.urls.set(route, {});
}

const errors = await validateFiles(
  pages.map(
    (page): FileObject => ({
      content: page.content,
      path: page.path,
      url: page.url,
    })
  ),
  {
    // Links resolve against the linking page's URL, as in the browser.
    baseUrl: "https://docs-backstage.amajor.ai",
    checkRelativePaths: "as-url",
    markdown: { components: { Card: { attributes: ["href"] } } },
    scanned,
  }
);

printErrors(errors, true);
console.info(`Checked links in ${pages.length} docs pages.`);
