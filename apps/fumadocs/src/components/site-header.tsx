"use client";

import { useDocsLayout } from "fumadocs-ui/layouts/docs";
import { useTheme } from "fumadocs-ui/provider/base";
import { Moon, PanelLeft, Star, Sun } from "lucide-react";
import { useEffect, useState } from "react";

import { BackstageMark } from "@/components/backstage-mark";
import { docsRoute, githubRepoUrl, mainSiteUrl } from "@/lib/shared";

import "../styles/site-header.css";

/**
 * The website's header (apps/web/src/components/landing/site/chrome.tsx) on
 * the docs: the same mark and name, the same section links in the same
 * order, the light switch, GitHub with its star count, and the ink Download
 * pill. The section links go back to the website; Docs is the page you are on.
 * On a phone the section links hide, as on the website, and the search and
 * the sidebar drawer buttons take their place.
 */
const NAV_LINKS = [
  [`${mainSiteUrl}/#record`, "Record"],
  [`${mainSiteUrl}/#edit`, "Edit"],
  [`${mainSiteUrl}/#design`, "Design"],
  [`${mainSiteUrl}/#agents`, "Agents"],
  [`${mainSiteUrl}/#pricing`, "Pricing"],
] as const;

const TRAILING_ZERO_RE = /\.0$/;

/** 950 stays "950"; 1,240 becomes "1.2k". The same rule as the website. */
function formatStars(n: number): string {
  if (n >= 1000) {
    return `${(n / 1000).toFixed(1).replace(TRAILING_ZERO_RE, "")}k`;
  }
  return String(n);
}

function useGitHubStars(): string | null {
  const [stars, setStars] = useState<string | null>(null);
  useEffect(() => {
    fetch("https://api.github.com/repos/amajorai/backstage")
      .then((r) => r.json())
      .then((d) => {
        if (typeof d.stargazers_count === "number") {
          setStars(formatStars(d.stargazers_count));
        }
      })
      .catch(() => {
        // The count is decoration. Leave it out when GitHub is unreachable.
      });
  }, []);
  return stars;
}

function GitHubIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path d="M12 .3a12 12 0 0 0-3.8 23.38c.6.12.83-.26.83-.57L9 21.07c-3.34.72-4.04-1.61-4.04-1.61-.55-1.39-1.33-1.76-1.33-1.76-1.09-.74.08-.73.08-.73 1.2.09 1.83 1.24 1.83 1.24 1.07 1.83 2.81 1.3 3.5 1 .1-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.55 3.29-1.23 3.29-1.23.64 1.66.24 2.88.12 3.18a4.65 4.65 0 0 1 1.23 3.22c0 4.61-2.8 5.63-5.48 5.92.42.36.81 1.1.81 2.22l-.01 3.29c0 .32.21.7.82.58A12 12 0 0 0 12 .3" />
    </svg>
  );
}

function LightsButton() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const dark = mounted && resolvedTheme === "dark";
  const Icon = dark ? Sun : Moon;
  return (
    <button
      aria-label={dark ? "Switch to light" : "Switch to dark"}
      className="bs-head-icon bs-head-lights"
      onClick={() => setTheme(dark ? "light" : "dark")}
      type="button"
    >
      <Icon aria-hidden="true" size={17} />
    </button>
  );
}

export function SiteHeader() {
  const { slots } = useDocsLayout();
  const stars = useGitHubStars();
  const SearchSm = slots.searchTrigger ? slots.searchTrigger.sm : null;
  const SearchFull = slots.searchTrigger ? slots.searchTrigger.full : null;
  const SidebarTrigger = slots.sidebar.trigger;

  return (
    <header className="bs-head" id="bs-site-header">
      <div className="bs-head-bar">
        <a className="bs-head-brand" href={mainSiteUrl}>
          <span className="bs-head-mark">
            <BackstageMark size={25} />
          </span>
          Backstage
        </a>
        <a className="bs-head-docs" href={docsRoute}>
          Docs
        </a>
        <nav aria-label="Sections" className="bs-head-links">
          {NAV_LINKS.map(([href, label]) => (
            <a href={href} key={label}>
              {label}
            </a>
          ))}
          <a aria-current="page" data-active="true" href={docsRoute}>
            Docs
          </a>
        </nav>
        <span className="bs-head-spacer" />
        {SearchFull ? (
          <span className="bs-head-wide">
            <SearchFull className="bs-head-search" hideIfDisabled />
          </span>
        ) : null}
        {SearchSm ? (
          <span className="bs-head-phone">
            <SearchSm className="bs-head-icon" hideIfDisabled />
          </span>
        ) : null}
        <LightsButton />
        <a
          aria-label={
            stars
              ? `Backstage on GitHub, ${stars} stars`
              : "Backstage on GitHub"
          }
          className="bs-head-icon bs-head-stars"
          href={githubRepoUrl}
          rel="noopener"
          target="_blank"
        >
          <GitHubIcon size={16} />
          {stars ? (
            <span className="bs-head-star-count">
              <Star aria-hidden="true" className="bs-head-star" size={13} />
              {stars}
            </span>
          ) : null}
        </a>
        <a className="bs-head-cta" href={`${mainSiteUrl}/download`}>
          Download
        </a>
        <span className="bs-head-phone">
          <SidebarTrigger
            aria-label="Open the docs menu"
            className="bs-head-icon"
          >
            <PanelLeft aria-hidden="true" size={18} />
          </SidebarTrigger>
        </span>
      </div>
    </header>
  );
}
