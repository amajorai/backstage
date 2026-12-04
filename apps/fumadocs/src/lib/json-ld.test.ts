import { expect, test } from "bun:test";

import { docsPageJsonLd } from "./json-ld";

const page = {
  description: "Every component the docs can use.",
  image: "/og/docs/test/image.png",
  path: "/docs/test",
  title: "Components",
};

test("with a public origin, the page is a TechArticle in a site graph with its breadcrumb", () => {
  const data = docsPageJsonLd(
    { ...page, lastModified: new Date("2026-12-01T10:00:00Z") },
    "https://docs.example.com"
  );
  const nodes = data["@graph"] as Record<string, unknown>[];
  expect(nodes.map((node) => node["@type"])).toEqual([
    "WebSite",
    "TechArticle",
    "BreadcrumbList",
  ]);
  expect(nodes[1]).toMatchObject({
    "@id": "https://docs.example.com/docs/test#article",
    dateModified: "2026-12-01T10:00:00.000Z",
    headline: "Components",
    image: ["https://docs.example.com/og/docs/test/image.png"],
    isPartOf: { "@id": "https://docs.example.com/#website" },
  });
  const crumbs = nodes[2]?.itemListElement as Record<string, unknown>[];
  expect(crumbs.map((crumb) => crumb.item)).toEqual([
    "https://docs.example.com/",
    "https://docs.example.com/docs",
    "https://docs.example.com/docs/test",
  ]);
});

test("without a public origin, no relative address is published", () => {
  const data = docsPageJsonLd(page, "");
  expect(data["@type"]).toBe("TechArticle");
  expect(data.url).toBeUndefined();
  expect(data.image).toBeUndefined();
  expect(JSON.stringify(data)).not.toContain("/docs/test");
});
