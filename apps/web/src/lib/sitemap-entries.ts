import type { MetadataRoute } from "next";
import {
  COMMITTED_DATES,
  latestDate,
  type PageDates,
  pageDate,
} from "./page-dates";
import { SITE_PAGES } from "./site-pages";

/**
 * The sitemap: every public page with the date it last changed. The download
 * page also changes when a release comes out, since it lists that release's
 * files, so its date is the later of the two. A page with no known date is
 * listed without one rather than dated at build time.
 */
export function sitemapEntries(
  origin: string,
  releasedAt?: Date,
  dates: PageDates = COMMITTED_DATES
): MetadataRoute.Sitemap {
  return SITE_PAGES.map((page) => {
    const changed = pageDate(page.path, dates);
    const lastModified =
      page.path === "/download" ? latestDate(changed, releasedAt) : changed;
    return {
      url: page.path === "/" ? origin : `${origin}${page.path}`,
      ...(lastModified ? { lastModified } : {}),
      changeFrequency: page.changeFrequency,
      priority: page.priority,
    };
  });
}
