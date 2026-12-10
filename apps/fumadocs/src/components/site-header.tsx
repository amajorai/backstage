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
 * order, the light switch, the GitHub star pill, and the ink Download pill. The section links go back to the website; Docs is the page you are on.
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

/**
 * The repo's star count: undefined while loading, null when GitHub did not
 * answer or there are no stars yet. The header then says "Star" and shows no
 * number.
 */
function useGitHubStars(): string | null | undefined {
  const [stars, setStars] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    fetch("https://api.github.com/repos/amajorai/backstage")
      .then((r) => r.json())
      .then((d) => {
        setStars(
          typeof d.stargazers_count === "number" && d.stargazers_count > 0
            ? formatStars(d.stargazers_count)
            : null
        );
      })
      .catch(() => {
        // The count is decoration. Leave it out when GitHub is unreachable.
        setStars(null);
      });
  }, []);
  return stars;
}

/** What a screen reader says for the star pill. */
function githubLabel(stars: string | null | undefined): string {
  if (!stars) {
    return "Backstage on GitHub";
  }
  return `Backstage on GitHub, ${stars} ${stars === "1" ? "star" : "stars"}`;
}

/**
 * The star pill, as on the website and the Alchemy header: a star and the
 * repo's star count, with no GitHub mark. Without a count it reads "Star",
 * never a zero. While the count loads a soft bar holds its place.
 */
function StarsLink() {
  const stars = useGitHubStars();
  return (
    <a
      aria-label={githubLabel(stars)}
      className="bs-head-stars"
      href={githubRepoUrl}
      rel="noopener"
      target="_blank"
    >
      <Star aria-hidden="true" className="bs-head-star" size={14} />
      {stars === undefined ? (
        <span aria-hidden="true" className="bs-head-star-wait" />
      ) : (
        (stars ?? "Star")
      )}
    </a>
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
        <StarsLink />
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
