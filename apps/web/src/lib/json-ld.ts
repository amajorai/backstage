// schema.org structured data for search engines and AI answer engines. Every
// value comes from the site's own data: the price from ./price (it flips by
// date), the questions from the FAQ the home page shows, the version from the
// latest GitHub release. No ratings, reviews or counts.

import {
  FAQ_ITEMS,
  FEATURES,
  GITHUB_URL,
  SEO_DESCRIPTION,
  SITE_NAME,
  SITE_URL,
} from "@/components/landing/content";
import {
  isLaunchPrice,
  LAUNCH_ENDS_ISO,
  priceAt,
} from "@/components/landing/price";
import type { InnerPage } from "./site-pages";

export type JsonLdNode = Record<string, unknown>;

export interface JsonLdGraph {
  "@context": "https://schema.org";
  "@graph": JsonLdNode[];
}

export const ORG_ID = "https://amajor.ai/#organization";
export const WEBSITE_ID = `${SITE_URL}/#website`;
export const APP_ID = `${SITE_URL}/#app`;
const SHARE_IMAGE = `${SITE_URL}/opengraph-image.jpg`;

const organization = (): JsonLdNode => ({
  "@type": "Organization",
  "@id": ORG_ID,
  name: "A Major",
  url: "https://amajor.ai",
  email: "hello@amajor.ai",
  sameAs: ["https://x.com/amajor_ai", "https://github.com/amajorai"],
});

const website = (): JsonLdNode => ({
  "@type": "WebSite",
  "@id": WEBSITE_ID,
  url: SITE_URL,
  name: SITE_NAME,
  publisher: { "@id": ORG_ID },
  inLanguage: "en",
});

/** The app and what it costs at `now`, from the same helper as the page. */
export function softwareApplication(now: number, version?: string): JsonLdNode {
  return {
    "@type": "SoftwareApplication",
    "@id": APP_ID,
    name: SITE_NAME,
    url: SITE_URL,
    description: SEO_DESCRIPTION,
    applicationCategory: "MultimediaApplication",
    applicationSubCategory: "Screen recorder, video editor, image editor",
    operatingSystem: "Windows 10+, macOS 11+, Linux",
    ...(version ? { softwareVersion: version } : {}),
    downloadUrl: `${SITE_URL}/download`,
    installUrl: `${SITE_URL}/download`,
    image: SHARE_IMAGE,
    featureList: FEATURES,
    license: "https://www.gnu.org/licenses/agpl-3.0.html",
    isAccessibleForFree: true,
    publisher: { "@id": ORG_ID },
    sameAs: [GITHUB_URL],
    offers: [
      {
        "@type": "Offer",
        name: "Free download",
        price: "0",
        priceCurrency: "USD",
        url: `${SITE_URL}/download`,
      },
      {
        "@type": "Offer",
        name: "Backstage Lifetime",
        price: String(priceAt(now)),
        priceCurrency: "USD",
        ...(isLaunchPrice(now) ? { priceValidUntil: LAUNCH_ENDS_ISO } : {}),
        url: `${SITE_URL}/#pricing`,
        availability: "https://schema.org/InStock",
      },
    ],
  };
}

/** The questions the home page's FAQ shows, word for word. */
const faqPage = (): JsonLdNode => ({
  "@type": "FAQPage",
  "@id": `${SITE_URL}/#faq`,
  mainEntity: FAQ_ITEMS.map((item) => ({
    "@type": "Question",
    name: item.q,
    acceptedAnswer: { "@type": "Answer", text: item.a },
  })),
});

/** The home page: the maker, the site, the app with its offer, the FAQ. */
export function homeJsonLd(now: number, version?: string): JsonLdGraph {
  return {
    "@context": "https://schema.org",
    "@graph": [
      organization(),
      website(),
      softwareApplication(now, version),
      faqPage(),
    ],
  };
}

/** Any other public page: the page in the site, and its breadcrumb. */
export function pageJsonLd(page: InnerPage): JsonLdGraph {
  const url = `${SITE_URL}${page.path}`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      organization(),
      website(),
      {
        "@type": "WebPage",
        "@id": `${url}#webpage`,
        url,
        name: `${page.title} | ${SITE_NAME}`,
        description: page.description,
        inLanguage: "en",
        isPartOf: { "@id": WEBSITE_ID },
        about: { "@id": APP_ID },
        publisher: { "@id": ORG_ID },
        breadcrumb: { "@id": `${url}#breadcrumb` },
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${url}#breadcrumb`,
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: SITE_NAME,
            item: SITE_URL,
          },
          { "@type": "ListItem", position: 2, name: page.name, item: url },
        ],
      },
    ],
  };
}

const LESS_THAN = /</g;

/** JSON for a script tag; `<` is escaped so text cannot close the tag. */
export function serializeJsonLd(data: JsonLdGraph): string {
  return JSON.stringify(data).replace(LESS_THAN, "\\u003c");
}
