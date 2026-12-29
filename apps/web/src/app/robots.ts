import type { MetadataRoute } from "next";
import { SITE_URL } from "@/components/landing/content";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/api/",
          "/dashboard",
          "/forgot-password",
          "/login",
          "/reset-password",
          "/social",
          "/success",
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
