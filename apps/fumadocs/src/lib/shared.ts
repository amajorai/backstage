export const appName = "Backstage";
export const appDescription =
  "How to record your screen, edit video, design images and work with AI agents in Backstage, the open-source desktop studio by A Major.";
export const docsRoute = "/docs";
export const docsImageRoute = "/og/docs";
export const docsContentRoute = "/llms.mdx/docs";

/**
 * Absolute origin of the docs site, used for canonical URLs, the sitemap,
 * robots.txt, JSON-LD and the llms files. Set NEXT_PUBLIC_SITE_URL at build
 * time to serve the docs from another host.
 */
export const siteUrl = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://docs.backstage.amajor.ai"
).replace(/\/+$/, "");

/** The marketing site. NEXT_PUBLIC_MAIN_SITE_URL points at a staging host. */
export const mainSiteUrl = (
  process.env.NEXT_PUBLIC_MAIN_SITE_URL ?? "https://backstage.amajor.ai"
).replace(/\/+$/, "");

export const gitConfig = {
  branch: "master",
  /** The docs folder inside the monorepo. */
  contentDir: "apps/fumadocs/content/docs",
  repo: "backstage",
  user: "amajorai",
};

export const githubRepoUrl = `https://github.com/${gitConfig.user}/${gitConfig.repo}`;

/** The page's MDX source on GitHub, for "Open in GitHub" and edits. */
export function githubSourceUrl(pagePath: string): string {
  return `${githubRepoUrl}/blob/${gitConfig.branch}/${gitConfig.contentDir}/${pagePath}`;
}
