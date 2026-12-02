"use client";

import { Moon, Sun } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useState } from "react";
import "./chrome.css";
import { click as playClick } from "@/lib/sounds";
import { GITHUB_URL, PRICE } from "../content";
import { CurtainMark, GitHubIcon } from "./icons";
import type { HouseLights } from "./use-house-lights";

/** The one button in the nav: a link to another page, or an action here. */
export type NavCta = { label: string } & (
  | { href: Route }
  | { onClick: () => void }
);

// Section links start with "/" so they work from every page of the site.
const NAV_LINKS = [
  ["/#record", "Record"],
  ["/#edit", "Edit"],
  ["/#design", "Design"],
  ["/#agents", "Agents"],
  ["/#pricing", "Pricing"],
] as const;

const FOOTER_COLUMNS = [
  {
    title: "Product",
    links: [
      ["/#record", "Screen recorder"],
      ["/#edit", "Video editor"],
      ["/#design", "Thumbnail maker"],
      ["/#agents", "AI agents"],
      ["/#pricing", `Pricing ($${PRICE})`],
      ["/download", "Download"],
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
    ],
  },
] as const;

function Brand() {
  return (
    <a className="bh-brand" href="/">
      <span className="bh-brand-tile">
        <CurtainMark size={17} />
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

function CtaButton({ cta, scrolled }: { cta: NavCta; scrolled: boolean }) {
  const look = {
    className: "bh-btn bh-nav-cta",
    "data-look": scrolled ? "velvet" : "cream",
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
  stars: string | null;
}) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className="bh-nav" data-scrolled={scrolled ? "" : undefined}>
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
        <a
          aria-label="Backstage on GitHub"
          className="bh-nav-icon bh-nav-stars"
          href={GITHUB_URL}
          onClick={playClick}
          rel="noopener"
          target="_blank"
        >
          <GitHubIcon size={16} />
          {stars ? <span>{stars}</span> : null}
        </a>
        <CtaButton cta={cta} scrolled={scrolled} />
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
              Record, edit and design in one desktop app. Made by{" "}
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
