import type { JsonLdData } from "@/components/json-ld";

import { appDescription, appName, docsRoute, siteUrl } from "./shared";
import { type DocsPage, getPageAbsoluteUrl, getPageImageUrl } from "./source";

/** A docs page as a TechArticle with its breadcrumb, for search engines. */
export function pageJsonLd(page: DocsPage): JsonLdData {
  const url = getPageAbsoluteUrl(page);
  const publisher = {
    "@type": "Organization",
    name: "A Major",
    url: "https://amajor.ai",
  };
  const crumbs = [
    { item: `${siteUrl}${docsRoute}`, name: `${appName} Docs` },
    ...(page.slugs.length > 0 ? [{ item: url, name: page.data.title }] : []),
  ];

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@id": `${url}#article`,
        "@type": "TechArticle",
        author: publisher,
        dateModified: page.data.lastModified?.toISOString(),
        description: page.data.description ?? appDescription,
        headline: page.data.title,
        image: `${siteUrl}${getPageImageUrl(page).url}`,
        inLanguage: "en",
        mainEntityOfPage: url,
        publisher,
        url,
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: crumbs.map((crumb, index) => ({
          "@type": "ListItem",
          item: crumb.item,
          name: crumb.name,
          position: index + 1,
        })),
      },
    ],
  };
}
