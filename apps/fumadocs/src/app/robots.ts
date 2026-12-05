import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/shared";

// Search engines and AI crawlers are welcome to read the docs (see also
// /llms.txt); only the API routes are off limits.
export default function robots(): MetadataRoute.Robots {
  return {
    host: siteUrl,
    rules: [{ allow: "/", disallow: ["/api/"], userAgent: "*" }],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
