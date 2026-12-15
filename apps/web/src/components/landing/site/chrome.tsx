"use client";

import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerItem,
  DropDrawerTrigger,
} from "@repo/ui/dropdrawer";
import { useIsMobile } from "@repo/ui/hooks/use-mobile";
import { Menu, Moon, Star, Sun, X } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import "./chrome.css";
import { Skeleton } from "@/components/skeleton";
import { click as playClick } from "@/lib/sounds";
import { DOCS_URL, GITHUB_URL } from "../content";
import { BackstageMark } from "./icons";
import type { HouseLights } from "./use-house-lights";

/** The one button in the nav: a link to another page, or an action here. */
export type NavCta = { label: string } & (
  | { href: Route }
  | { onClick: () => void }
);

// The docs' own front page (the bare host only redirects there).
const DOCS_HOME = `${DOCS_URL}/docs`;

// Our own sites (the docs, A Major) open in this tab like a page of this
// site, so Back returns here. Only third-party links open a new tab.
const OWN_SITE = /^https:\/\/([a-z0-9-]+\.)*amajor\.ai(\/|$)/;

// Section links start with "/" so they work from every page of the site.
const NAV_LINKS = [
  ["/#record", "Record"],
  ["/#edit", "Edit"],
  ["/#design", "Design"],
  ["/#agents", "Agents"],
  ["/#pricing", "Pricing"],
  [DOCS_HOME, "Docs"],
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
      ["/dashboard", "Account"],
      [DOCS_HOME, "Docs"],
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
  // On an iPad the section links fold into a menu under the bar; on a
  // phone the same links open in a drawer from the bottom.
  const [menuOpen, setMenuOpen] = useState(false);
  const header = useRef<HTMLElement>(null);
  const isMobile = useIsMobile();

  useEffect(() => {
    // The drawer closes itself on Escape and on a tap outside it.
    if (!menuOpen || isMobile) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    const onPointer = (event: PointerEvent) => {
      if (!header.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [menuOpen, isMobile]);

  const MenuIcon = menuOpen ? X : Menu;

  return (
    <header className="bh-nav" ref={header}>
      <div className="bh-wrap bh-glass bh-nav-bar">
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
        {isMobile ? (
          <DropDrawer onOpenChange={setMenuOpen} open={menuOpen}>
            <DropDrawerTrigger
              aria-label="Open the menu"
              className="bh-nav-icon bh-nav-menu-btn"
              onClick={playClick}
            >
              <Menu aria-hidden="true" size={19} />
            </DropDrawerTrigger>
            <DropDrawerContent title="Menu">
              {NAV_LINKS.map(([href, label]) => (
                <DropDrawerItem
                  key={href}
                  onClick={(event) => {
                    playClick();
                    // On iOS the drawer holds the page still while it is
                    // open and puts the scroll back as it closes, which
                    // would undo the jump to a section. The jump waits for
                    // the drawer to let go of the page.
                    event.preventDefault();
                    window.setTimeout(() => window.location.assign(href), 120);
                  }}
                  // biome-ignore lint/a11y/useAnchorContent: the item's label below is the link's text
                  render={<a href={href} />}
                >
                  {label}
                </DropDrawerItem>
              ))}
            </DropDrawerContent>
          </DropDrawer>
        ) : (
          <button
            aria-controls="bh-nav-menu"
            aria-expanded={menuOpen}
            aria-label={menuOpen ? "Close the menu" : "Open the menu"}
            className="bh-nav-icon bh-nav-menu-btn"
            onClick={() => {
              playClick();
              setMenuOpen((open) => !open);
            }}
            type="button"
          >
            <MenuIcon aria-hidden="true" size={19} />
          </button>
        )}
      </div>
      {menuOpen && !isMobile ? (
        <nav
          aria-label="Menu"
          className="bh-wrap bh-glass bh-nav-menu"
          id="bh-nav-menu"
        >
          {NAV_LINKS.map(([href, label]) => (
            <a
              href={href}
              key={href}
              onClick={() => {
                playClick();
                setMenuOpen(false);
              }}
            >
              {label}
            </a>
          ))}
        </nav>
      ) : null}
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
              <h2>{column.title}</h2>
              {column.links.map(([href, label]) => {
                const outside = href.startsWith("http") && !OWN_SITE.test(href);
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
