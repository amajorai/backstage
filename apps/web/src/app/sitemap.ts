import type { MetadataRoute } from "next";
import { SITE_URL } from "@/components/landing/content";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  return [
    {
      url: SITE_URL,
      lastModified,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${SITE_URL}/download`,
      lastModified,
      changeFrequency: "weekly",
      priority: 0.8,
    },
  ];
}
