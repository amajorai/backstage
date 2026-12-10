"use client";

import { Moon, Star, Sun } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import "./chrome.css";
import { Skeleton } from "@/components/skeleton";
import { click as playClick } from "@/lib/sounds";
import { GITHUB_URL } from "../content";
import { BackstageMark } from "./icons";
import type { HouseLights } from "./use-house-lights";

/** The one button in the nav: a link to another page, or an action here. */
export type NavCta = { label: string } & (
  | { href: Route }
  | { onClick: () => void }
);

const DOCS_URL = "https://docs-backstage.amajor.ai";

// Section links start with "/" so they work from every page of the site.
const NAV_LINKS = [
  ["/#record", "Record"],
  ["/#edit", "Edit"],
  ["/#design", "Design"],
  ["/#agents", "Agents"],
  ["/#pricing", "Pricing"],
  [DOCS_URL, "Docs"],
] as const;

const FOOTER_COLUMNS = [
  {
    title: "Product",
    links: [
      ["/#record", "Screen recorder"],
      ["/#edit", "Video editor"],
      ["/#design", "Thumbnail maker"],
      ["/#agents", "AI agents"],
      ["/#pricing", "Pricing"],
      ["/download", "Download"],
      [DOCS_URL, "Docs"],
    ],
  },
  {
    title: "Open source",
    links: [
      [GITHUB_URL, "GitHub"],
      [`${GITHUB_URL}/releases`, "Releases"],
      [`${GITHUB_URL}/issues`, "Issues"],
      [`${GITHUB_URL}/blob/master/LICENSE`, "License"],
    ],
  },
  {
    title: "Company",
    links: [
      ["https://amajor.ai", "A Major"],
      ["mailto:hello@amajor.ai", "Contact"],
      ["https://twitter.com/amajor_ai", "X"],
      ["/privacy", "Privacy"],
      ["/credits", "Credits"],
      ["/brand", "Brand kit"],
    ],
  },
] as const;

function Brand() {
  return (
    <a className="bh-brand" href="/">
      <span className="bh-brand-tile">
        <BackstageMark bare size={25} />
      </span>
      Backstage
    </a>
  );
}

function LightsButton({ lights }: { lights: HouseLights }) {
  const Icon = lights.lightsUp ? Moon : Sun;
  return (
    <button
      aria-label={lights.lightsUp ? "Switch to dark" : "Switch to light"}
      className="bh-nav-icon"
      onClick={lights.toggle}
      type="button"
    >
      <Icon aria-hidden="true" size={17} />
    </button>
  );
}

/** What a screen reader says for the star pill. */
function githubLabel(stars: string | null | undefined): string {
  if (!stars) {
    return "Backstage on GitHub";
  }
  return `Backstage on GitHub, ${stars} ${stars === "1" ? "star" : "stars"}`;
}

/**
 * The star pill, as on the Alchemy header: a star and the repo's star count,
 * with no GitHub mark. Without a count it reads "Star", never a zero.
 */
function StarsLink({ stars }: { stars: string | null | undefined }) {
  return (
    <a
      aria-label={githubLabel(stars)}
      className="bh-nav-stars"
      href={GITHUB_URL}
      onClick={playClick}
      rel="noopener"
      target="_blank"
    >
      <Star aria-hidden="true" className="bh-nav-star" size={14} />
      <Skeleton
        data={stars === undefined ? undefined : (stars ?? "Star")}
        label="Loading star count"
        sample="12"
      >
        {(label) => <span>{label}</span>}
      </Skeleton>
    </a>
  );
}

function CtaButton({ cta }: { cta: NavCta }) {
  const look = {
    className: "bh-btn bh-nav-cta",
    "data-look": "ink",
    "data-size": "sm",
  };
  if ("href" in cta) {
    return (
      <Link {...look} href={cta.href} onClick={playClick}>
        {cta.label}
      </Link>
    );
  }
  return (
    <button {...look} onClick={cta.onClick} type="button">
      {cta.label}
    </button>
  );
}

export function Nav({
  cta,
  lights,
  stars,
}: {
  cta: NavCta;
  lights: HouseLights;
  /** undefined while loading, null when there is no count to show. */
  stars: string | null | undefined;
}) {
  return (
    <header className="bh-nav">
      <div className="bh-wrap bh-nav-bar">
        <Brand />
        <nav aria-label="Sections" className="bh-nav-links">
          {NAV_LINKS.map(([href, label]) => (
            <a href={href} key={href} onClick={playClick}>
              {label}
            </a>
          ))}
        </nav>
        <span className="bh-nav-spacer" />
        <LightsButton lights={lights} />
        <StarsLink stars={stars} />
        <CtaButton cta={cta} />
      </div>
    </header>
  );
}

export function Footer({ lights }: { lights: HouseLights }) {
  return (
    <footer className="bh-footer">
      <div className="bh-wrap">
        <div className="bh-footer-grid">
          <div>
            <Brand />
            <p className="bh-footer-blurb">
              The open-source Canva alternative, with screen recording and
              video, on your own computer. Made by{" "}
              <a href="https://amajor.ai" onClick={playClick}>
                A Major
              </a>
              .
            </p>
          </div>
          {FOOTER_COLUMNS.map((column) => (
            <div className="bh-footer-col" key={column.title}>
              <h4>{column.title}</h4>
              {column.links.map(([href, label]) => {
                const outside = href.startsWith("http");
                return (
                  <a
                    href={href}
                    key={href}
                    onClick={playClick}
                    rel={outside ? "noopener" : undefined}
                    target={outside ? "_blank" : undefined}
                  >
                    {label}
                  </a>
                );
              })}
            </div>
          ))}
        </div>
        <div className="bh-credits">
          <span>© 2026 A Major</span>
          <LightsButton lights={lights} />
        </div>
      </div>
    </footer>
  );
}
