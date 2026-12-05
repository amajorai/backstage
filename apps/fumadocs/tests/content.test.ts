/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";

/*
 * House rules for the written docs, checked on the real files in
 * content/docs: every page is in its folder's meta.json, every page has a
 * title and a short description, sidebar icons exist, and the writing rules
 * hold (no em or en dashes, no colon right after inline code, no
 * placeholders).
 */
const CONTENT_DIR = join(import.meta.dir, "..", "content", "docs");
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---/;
const MDX_EXTENSION = /\.mdx$/;
// En dash (U+2013) and em dash (U+2014).
const DASHES = new RegExp(`[${String.fromCharCode(0x20_13, 0x20_14)}]`);
const COLON_AFTER_CODE = /`[^`\n]+`:/;
const PLACEHOLDER = /\b(TODO|TBD|FIXME|lorem ipsum|coming soon)\b/i;
const CODE_FENCE = /^```[\s\S]*?^```/gm;
const DESCRIPTION_MAX = 160;
const LINE_BREAK = /\r?\n/;

interface Meta {
  pages: string[];
  title?: string;
}

function listMdx(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      return listMdx(full);
    }
    return name.endsWith(".mdx") ? [full] : [];
  });
}

function field(text: string, name: string): string | undefined {
  const block = text.match(FRONTMATTER)?.[1] ?? "";
  const line = block.split(LINE_BREAK).find((l) => l.startsWith(`${name}:`));
  return line?.slice(name.length + 1).trim();
}

function readMeta(dir: string): Meta {
  return JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")) as Meta;
}

const files = listMdx(CONTENT_DIR);
const folders = [
  CONTENT_DIR,
  ...new Set(
    files.map((file) => dirname(file)).filter((d) => d !== CONTENT_DIR)
  ),
];
// The sidebar resolves `icon` through lucide-react's `icons` map
// (fumadocs-core/source/lucide-icons), so a name must be a key there.
const { icons } = await import("lucide-react");

describe("sidebar", () => {
  for (const dir of folders) {
    const name = relative(CONTENT_DIR, dir) || "content/docs";
    test(`${name}: meta.json lists every page and folder exactly once`, () => {
      const meta = readMeta(dir);
      const entries = readdirSync(dir).flatMap((entry) => {
        if (statSync(join(dir, entry)).isDirectory()) {
          return [entry];
        }
        return entry.endsWith(".mdx") ? [entry.replace(MDX_EXTENSION, "")] : [];
      });
      const listed = meta.pages.filter(
        (page) => page !== "..." && !page.startsWith("---")
      );
      expect([...listed].sort()).toEqual([...entries].sort());
    });
  }
});

describe("pages", () => {
  for (const file of files) {
    const name = relative(CONTENT_DIR, file);
    const text = readFileSync(file, "utf8");
    const prose = text.replace(CODE_FENCE, "");

    test(`${name}: has a title and a short description`, () => {
      expect(field(text, "title")).toBeTruthy();
      const description = field(text, "description") ?? "";
      expect(description.length).toBeGreaterThan(0);
      expect(description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    });

    test(`${name}: sidebar icon exists in lucide-react`, () => {
      const icon = field(text, "icon");
      if (icon) {
        expect(Object.hasOwn(icons, icon)).toBe(true);
      }
    });

    test(`${name}: no em or en dashes`, () => {
      expect(text).not.toMatch(DASHES);
    });

    test(`${name}: no colon right after inline code`, () => {
      expect(prose).not.toMatch(COLON_AFTER_CODE);
    });

    test(`${name}: no placeholders`, () => {
      expect(prose).not.toMatch(PLACEHOLDER);
    });
  }
});
