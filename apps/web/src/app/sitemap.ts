import type { MetadataRoute } from "next";
import { SITE_URL } from "@/components/landing/content";
import { fetchLatestRelease, releaseDate } from "@/lib/latest-release";
import { sitemapEntries } from "@/lib/sitemap-entries";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const release = await fetchLatestRelease();
  return sitemapEntries(SITE_URL, releaseDate(release));
}
