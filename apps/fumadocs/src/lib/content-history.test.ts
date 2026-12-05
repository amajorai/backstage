import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  createDateLookup,
  hasFullHistory,
  MANIFEST_FILE,
  manifestKey,
  staleEntries,
} from "./content-history";
import { createContentTimestampReader } from "./content-timestamps";

const copyDir = mkdtempSync(path.join(tmpdir(), "docs-copy-"));
afterAll(() => rmSync(copyDir, { force: true, recursive: true }));

describe("staleEntries", () => {
  const git = { "content/docs/a.mdx": "2026-12-01T10:00:00+08:00" };

  test("accepts a manifest date within the hook's margin", () => {
    expect(
      staleEntries(git, { "content/docs/a.mdx": "2026-12-01T02:00:40.000Z" })
    ).toEqual([]);
  });

  test("flags an old date, a missing page and a deleted page", () => {
    expect(
      staleEntries(
        { ...git, "content/docs/new.mdx": "2026-12-02T00:00:00Z" },
        {
          "content/docs/a.mdx": "2026-11-01T00:00:00Z",
          "content/docs/gone.mdx": "2026-10-01T00:00:00Z",
        }
      )
    ).toEqual([
      "content/docs/a.mdx",
      "content/docs/gone.mdx",
      "content/docs/new.mdx",
    ]);
  });

  test("flags a date that does not parse", () => {
    expect(staleEntries(git, { "content/docs/a.mdx": "soon" })).toEqual([
      "content/docs/a.mdx",
    ]);
  });
});

describe("a copy without Git history (the Docker image)", () => {
  mkdirSync(path.join(copyDir, "content", "docs"), { recursive: true });
  const page = path.join(copyDir, "content", "docs", "intro.mdx");
  writeFileSync(page, "# Intro\n");

  test("is not read as a full history", async () => {
    expect(await hasFullHistory(copyDir)).toBe(false);
  });

  test("keys pages with forward slashes, from absolute and relative paths", () => {
    expect(manifestKey(copyDir, page)).toBe("content/docs/intro.mdx");
    expect(manifestKey(copyDir, "content/docs/intro.mdx")).toBe(
      "content/docs/intro.mdx"
    );
  });

  test("dates a page from the manifest, and a page missing from it with nothing", async () => {
    writeFileSync(
      path.join(copyDir, MANIFEST_FILE),
      JSON.stringify({ "content/docs/intro.mdx": "2026-12-03T09:00:00Z" })
    );
    const read = createContentTimestampReader(createDateLookup(copyDir));
    expect((await read(page))?.toISOString()).toBe("2026-12-03T09:00:00.000Z");
    expect(
      await read(path.join(copyDir, "content", "docs", "x.mdx"))
    ).toBeNull();
  });
});

describe("this checkout", () => {
  const appDir = path.resolve(import.meta.dir, "..", "..");

  test("dates a committed page from Git, or from the manifest without history", async () => {
    const read = createContentTimestampReader(createDateLookup(appDir));
    const date = await read(path.join(appDir, "content", "docs", "index.mdx"));
    expect(date).toBeInstanceOf(Date);
  });
});
