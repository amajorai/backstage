/**
 * Public origin of the docs site, without a trailing slash, for absolute
 * links in the Markdown copies, JSON-LD and the MCP server. Set
 * NEXT_PUBLIC_DOCS_URL at build time; on Vercel the production domain is used
 * when it is unset. Empty otherwise, which leaves those links relative.
 */
const TRAILING_SLASHES = /\/+$/;

function readSiteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_DOCS_URL?.trim();
  if (configured) {
    return configured.replace(TRAILING_SLASHES, "");
  }
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  return vercel ? `https://${vercel}` : "";
}

export const siteUrl = readSiteUrl();

/**
 * Base for the absolute share picture addresses (og:image, twitter:image).
 * Without a public origin Next.js falls back to localhost, so set
 * NEXT_PUBLIC_DOCS_URL for every build that is published.
 */
export const metadataBase: URL | undefined = siteUrl
  ? new URL(siteUrl)
  : undefined;

/** The repository the docs live in, for "Open in GitHub". */
export const gitConfig = {
  user: "amajorai",
  repo: "backstage",
  branch: "master",
  contentDir: "apps/fumadocs/content/docs",
} as const;
