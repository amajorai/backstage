/// <reference types="bun" />
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const APPS = join(import.meta.dir, "..", "..");
const INSTALL_PAGE = "fumadocs/content/docs/get-started/install.mdx";
const RELEASE_FILES = "web/src/lib/release-files.ts";
const LINKED = /<DownloadFile file="([^"]+)"/g;
const ADDRESS = /^ +address: "([^"]+)",$/gm;

function all(file: string, pattern: RegExp): string[] {
  const text = readFileSync(join(APPS, file), "utf8");
  return [...text.matchAll(pattern)].map((match) => match[1] ?? "");
}

test("the install page offers every file the website has an address for", () => {
  const linked = all(INSTALL_PAGE, LINKED);
  expect(linked.length).toBeGreaterThan(0);
  expect(linked).toEqual(all(RELEASE_FILES, ADDRESS));
});
