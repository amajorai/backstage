import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";

import { BackstageMark } from "@/components/backstage-mark";

import { docsRoute, githubRepoUrl, mainSiteUrl } from "./shared";

/** Links back to the marketing site, in the same order as its header. */
const SITE_LINKS = [
  { text: "Download", url: `${mainSiteUrl}/download` },
  { text: "Website", url: mainSiteUrl },
] as const;

/** The navbar and sidebar options shared by the home page and the docs. */
export function baseOptions(): BaseLayoutProps {
  return {
    githubUrl: githubRepoUrl,
    links: SITE_LINKS.map((link) => ({ ...link, external: true })),
    nav: {
      title: (
        <span className="bs-nav-title">
          <BackstageMark size={22} />
          Backstage
          <span className="bs-nav-badge">Docs</span>
        </span>
      ),
      url: docsRoute,
    },
  };
}
