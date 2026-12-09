import { describe, expect, test } from "bun:test";
import { FAQ_ITEMS, SITE_URL } from "@/components/landing/content";
import {
  LAUNCH_ENDS_AT,
  LAUNCH_PRICE,
  LIST_PRICE,
} from "@/components/landing/price";
import { llmsFullText, llmsText } from "./llms";
import { SITE_PAGES } from "./site-pages";

const BEFORE_END = LAUNCH_ENDS_AT - 1000;
const AFTER_END = LAUNCH_ENDS_AT + 1000;
const LINK = /\]\((https?:\/\/[^)\s]+)\)/g;
// En dash (U+2013) and em dash (U+2014).
const DASHES = new RegExp(`[${String.fromCharCode(0x20_13, 0x20_14)}]`);

describe("llms.txt", () => {
  test("states the launch price, then the list price after it ends", () => {
    expect(llmsText(BEFORE_END)).toContain(`costs $${LAUNCH_PRICE} once`);
    expect(llmsText(BEFORE_END)).toContain("until 16 Dec 2026");
    expect(llmsText(AFTER_END)).toContain(`costs $${LIST_PRICE} once`);
    expect(llmsText(AFTER_END)).not.toContain("launch price");
  });

  test("links every public page, the docs and the source", () => {
    const text = llmsText(BEFORE_END);
    for (const page of SITE_PAGES) {
      const url =
        page.path === "/" ? `${SITE_URL}/` : `${SITE_URL}${page.path}`;
      expect(text).toContain(`(${url})`);
    }
    expect(text).toContain("(https://docs-backstage.amajor.ai/docs)");
    expect(text).toContain("(https://github.com/amajorai/backstage)");
  });

  test("links only to the site, the docs, GitHub and A Major", () => {
    const allowed = [
      SITE_URL,
      "https://docs-backstage.amajor.ai/",
      "https://github.com/amajorai/backstage",
      "https://amajor.ai",
    ];
    for (const text of [llmsText(BEFORE_END), llmsFullText(BEFORE_END)]) {
      for (const [, url] of text.matchAll(LINK)) {
        expect(allowed.some((start) => url.startsWith(start))).toBe(true);
      }
      expect(DASHES.test(text)).toBe(false);
    }
  });
});

describe("llms-full.txt", () => {
  test("has every question and answer the home page shows", () => {
    const text = llmsFullText(BEFORE_END);
    for (const item of FAQ_ITEMS) {
      expect(text).toContain(`### ${item.q}`);
      expect(text).toContain(item.a);
    }
  });
});
