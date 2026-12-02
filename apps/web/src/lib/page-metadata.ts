import type { Metadata } from "next";
import { SITE_NAME, X_HANDLE } from "@/components/landing/content";

const SHARE_IMAGE = "/opengraph-image.jpg";

/**
 * The metadata of one public page of the site: its title and description,
 * its canonical path, and the same card for search, links and X.
 */
export function pageMetadata({
  description,
  path,
  title,
}: {
  description: string;
  path: `/${string}`;
  title: string;
}): Metadata {
  const shareTitle = `${title} | ${SITE_NAME}`;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      url: path,
      siteName: SITE_NAME,
      title: shareTitle,
      description,
      images: [{ url: SHARE_IMAGE, width: 1200, height: 630 }],
    },
    twitter: {
      card: "summary_large_image",
      site: X_HANDLE,
      title: shareTitle,
      description,
      images: [SHARE_IMAGE],
    },
  };
}
