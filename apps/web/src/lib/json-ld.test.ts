import { describe, expect, test } from "bun:test";
import { FAQ_ITEMS, SITE_URL } from "@/components/landing/content";
import {
  LAUNCH_ENDS_AT,
  LAUNCH_ENDS_ISO,
  priceAt,
} from "@/components/landing/price";
import {
  homeJsonLd,
  type JsonLdNode,
  pageJsonLd,
  serializeJsonLd,
} from "./json-ld";
import { sitePage } from "./site-pages";

const BEFORE_END = LAUNCH_ENDS_AT - 1000;
const AFTER_END = LAUNCH_ENDS_AT + 1000;

const node = (graph: JsonLdNode[], type: string) =>
  graph.find((entry) => entry["@type"] === type);

const lifetimeOffer = (now: number) => {
  const app = node(homeJsonLd(now)["@graph"], "SoftwareApplication");
  const offers = app?.offers as JsonLdNode[];
  return offers.find((offer) => offer.name === "Backstage Lifetime");
};

describe("homeJsonLd", () => {
  test("has the maker, the site, the app and the FAQ", () => {
    const types = homeJsonLd(BEFORE_END)["@graph"].map((n) => n["@type"]);
    expect(types).toEqual([
      "Organization",
      "WebSite",
      "SoftwareApplication",
      "FAQPage",
    ]);
  });

  test("the offer follows the launch price and its end date", () => {
    expect(lifetimeOffer(BEFORE_END)?.price).toBe(String(priceAt(BEFORE_END)));
    expect(lifetimeOffer(BEFORE_END)?.priceValidUntil).toBe(LAUNCH_ENDS_ISO);
    expect(lifetimeOffer(AFTER_END)?.price).toBe(String(priceAt(AFTER_END)));
    expect(lifetimeOffer(AFTER_END)?.priceValidUntil).toBeUndefined();
  });

  test("the version is there only when a release is known", () => {
    const app = (version?: string) =>
      node(homeJsonLd(BEFORE_END, version)["@graph"], "SoftwareApplication");
    expect(app("2.0.9")?.softwareVersion).toBe("2.0.9");
    expect(app()).not.toHaveProperty("softwareVersion");
  });

  test("the FAQ has exactly the questions the page shows", () => {
    const faq = node(homeJsonLd(BEFORE_END)["@graph"], "FAQPage");
    const questions = (faq?.mainEntity as JsonLdNode[]).map((q) => q.name);
    expect(questions).toEqual(FAQ_ITEMS.map((item) => item.q));
  });

  test("makes up no ratings, reviews or counts", () => {
    const text = JSON.stringify(homeJsonLd(BEFORE_END));
    for (const made of ["aggregateRating", "review", "ratingValue"]) {
      expect(text).not.toContain(made);
    }
  });
});

describe("pageJsonLd", () => {
  test("names the page and its breadcrumb from the home page", () => {
    const page = sitePage("/credits");
    const graph = pageJsonLd(page)["@graph"];
    const webPage = node(graph, "WebPage");
    expect(webPage?.url).toBe(`${SITE_URL}/credits`);
    expect(webPage?.description).toBe(page.description);
    const crumbs = node(graph, "BreadcrumbList")
      ?.itemListElement as JsonLdNode[];
    expect(crumbs.map((crumb) => crumb.item)).toEqual([
      SITE_URL,
      `${SITE_URL}/credits`,
    ]);
  });
});

describe("serializeJsonLd", () => {
  test("escapes < so text cannot close the script tag", () => {
    const html = serializeJsonLd({
      "@context": "https://schema.org",
      "@graph": [{ "@type": "Thing", name: "</script>" }],
    });
    expect(html).not.toContain("</script>");
    expect(JSON.parse(html)["@graph"][0].name).toBe("</script>");
  });
});
