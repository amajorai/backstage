import type { Metadata } from "next";
import { SITE_NAME, X_HANDLE } from "@/components/landing/content";
import { type InnerPage, type SitePath, sitePage } from "./site-pages";

/** The share card (app/opengraph-image.jpg), 1200 by 630. */
export const SHARE_IMAGE = "/opengraph-image.jpg";

/** The card for search, links and X, with one title for all three. */
function shareCards(
  path: SitePath,
  title: string,
  description: string
): Pick<Metadata, "openGraph" | "twitter"> {
  return {
    openGraph: {
      type: "website",
      url: path,
      siteName: SITE_NAME,
      title,
      description,
      locale: "en_US",
      images: [{ url: SHARE_IMAGE, width: 1200, height: 630 }],
    },
    twitter: {
      card: "summary_large_image",
      site: X_HANDLE,
      creator: X_HANDLE,
      title,
      description,
      images: [SHARE_IMAGE],
    },
  };
}

/**
 * The metadata of one public page of the site: its title and description,
 * its own canonical path, and the same card for search, links and X.
 */
export function pageMetadata({
  description,
  path,
  title,
}: InnerPage): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    ...shareCards(path, `${title} | ${SITE_NAME}`, description),
  };
}

/** The home page's metadata: the full title, without the site suffix. */
export function homeMetadata(): Metadata {
  const { description, title } = sitePage("/");
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: "/" },
    ...shareCards("/", title, description),
  };
}
