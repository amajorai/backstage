import type { JsonLdData } from "@/components/json-ld";
import { siteUrl } from "@/lib/site";

export const SITE_NAME = "Backstage";

export interface JsonLdPage {
  /** Root-relative page address, as `page.url`. */
  path: string;
  title: string;
  description?: string;
  /** Root-relative share picture address. */
  image: string;
  lastModified?: Date;
}

/**
 * A docs page as schema.org data: the docs site, the page as a TechArticle
 * and its breadcrumb. Addresses are absolute only when the public origin is
 * known (NEXT_PUBLIC_DOCS_URL); without it they are left out rather than
 * published relative.
 */
export function docsPageJsonLd(page: JsonLdPage, origin = siteUrl): JsonLdData {
  const absolute = (path: string) => (origin ? `${origin}${path}` : undefined);
  const pageUrl = absolute(page.path);
  const websiteId = absolute("/#website");

  const article: JsonLdData = {
    "@type": "TechArticle",
    headline: page.title,
    description: page.description,
    inLanguage: "en",
    dateModified: page.lastModified?.toISOString(),
  };
  if (pageUrl && websiteId) {
    article["@id"] = `${pageUrl}#article`;
    article.url = pageUrl;
    article.mainEntityOfPage = pageUrl;
    article.image = [absolute(page.image)];
    article.isPartOf = { "@id": websiteId };
  }
  if (!(pageUrl && websiteId)) {
    return { "@context": "https://schema.org", ...article };
  }

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@id": websiteId,
        "@type": "WebSite",
        name: `${SITE_NAME} docs`,
        url: absolute("/"),
      },
      article,
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            item: absolute("/"),
            name: "Home",
            position: 1,
          },
          {
            "@type": "ListItem",
            item: absolute("/docs"),
            name: "Docs",
            position: 2,
          },
          { "@type": "ListItem", item: pageUrl, name: page.title, position: 3 },
        ],
      },
    ],
  };
}
