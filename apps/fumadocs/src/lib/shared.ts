import { siteUrl as configuredSiteUrl, gitConfig } from "./site";

export const appName = "Backstage";
export const appDescription =
  "How to record your screen, edit video, design images and work with AI agents in Backstage, the open-source desktop studio by A Major.";
export const docsRoute = "/docs";

/**
 * Absolute origin of the docs site, for metadata, the sitemap, robots.txt and
 * llms-full.txt, which need a full URL. It is NEXT_PUBLIC_DOCS_URL (see
 * site.ts) when set, and the public address otherwise.
 */
export const siteUrl = configuredSiteUrl || "https://docs-backstage.amajor.ai";

/** The marketing site. NEXT_PUBLIC_MAIN_SITE_URL points at a staging host. */
export const mainSiteUrl = (
  process.env.NEXT_PUBLIC_MAIN_SITE_URL ?? "https://backstage.amajor.ai"
).replace(/\/+$/, "");

/** Our own sites: the marketing site, A Major and its other products. */
const OWN_SITE = /^https:\/\/([a-z0-9-]+\.)*amajor\.ai(\/|$)/;

/**
 * Whether a link points at one of our own sites. Fumadocs opens every
 * absolute URL in a new tab, but the site and its docs are one product, so
 * these stay in the same tab and Back works both ways.
 */
export function isOwnSite(href: unknown): boolean {
  if (typeof href !== "string") {
    return false;
  }
  return (
    OWN_SITE.test(href) ||
    href === mainSiteUrl ||
    href.startsWith(`${mainSiteUrl}/`)
  );
}

export const githubRepoUrl = `https://github.com/${gitConfig.user}/${gitConfig.repo}`;
