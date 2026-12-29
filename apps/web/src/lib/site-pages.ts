// The public pages of the site, in one place: the title and description each
// page's metadata, structured data and llms.txt use, what the sitemap lists,
// and which source files make each page, so its date is the last commit that
// changed them. Account pages (/dashboard, /forgot-password, /login,
// /reset-password, /social, /success) and API routes stay out.

import { SEO_DESCRIPTION, SEO_TITLE } from "@/components/landing/content";

export type SitePath = "/" | "/download" | "/privacy" | "/credits" | "/brand";

export interface SitePage {
  changeFrequency: "weekly" | "monthly";
  description: string;
  /** The short name in breadcrumbs and link lists. */
  name: string;
  path: SitePath;
  priority: number;
  /** Files and folders under apps/web whose last commit dates the page. */
  sources: readonly string[];
  title: string;
}

export const SITE_PAGES: readonly SitePage[] = [
  {
    path: "/",
    name: "Home",
    title: SEO_TITLE,
    description: SEO_DESCRIPTION,
    changeFrequency: "weekly",
    priority: 1,
    sources: [
      "src/app/page.tsx",
      "src/components/landing/content.ts",
      "src/components/landing/price.ts",
      "src/components/landing/index.tsx",
      "src/components/landing/home",
    ],
  },
  {
    path: "/download",
    name: "Download",
    title: "Download for Mac, Windows and Linux",
    description:
      "Download Backstage free: a screen recorder, video editor and thumbnail maker in one open-source desktop app. Installers for Windows 10+, macOS 11+ and Linux (AppImage, deb).",
    changeFrequency: "weekly",
    priority: 0.8,
    sources: ["src/app/download"],
  },
  {
    path: "/privacy",
    name: "Privacy",
    title: "Privacy",
    description:
      "What Backstage keeps on your machine, and every time the app or this site sends something out: model downloads, a license check, AI you ask for, cookieless visitor counts on this site, and analytics you can switch off.",
    changeFrequency: "monthly",
    priority: 0.3,
    sources: ["src/app/privacy"],
  },
  {
    path: "/credits",
    name: "Credits",
    title: "Credits",
    description:
      "The open models, open-source libraries and typefaces Backstage is built on, with their makers and licenses.",
    changeFrequency: "monthly",
    priority: 0.3,
    sources: ["src/app/credits"],
  },
  {
    path: "/brand",
    name: "Brand kit",
    title: "Brand kit",
    description:
      "Download the Backstage logo, the cast, the colours and the typefaces, with a few short rules for using them.",
    changeFrequency: "monthly",
    priority: 0.3,
    sources: ["src/app/brand", "public/brand"],
  },
];

/** A public page other than the home page. */
export type InnerPage = SitePage & { path: Exclude<SitePath, "/"> };

/** One public page by its path. */
export function sitePage(path: "/"): SitePage;
export function sitePage(path: Exclude<SitePath, "/">): InnerPage;
export function sitePage(path: SitePath): SitePage {
  const page = SITE_PAGES.find((entry) => entry.path === path);
  if (!page) {
    throw new Error(`Not a public page: ${path}`);
  }
  return page;
}
