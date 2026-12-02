"use client";

import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import "@/styles/landing.css";
import "@/styles/stage-pages.css";
import { click as playClick } from "@/lib/sounds";
import { GITHUB_URL } from "./content";
import { stageFonts } from "./fonts";
import { LightsButton, useHouseLights } from "./house-lights";
import { Brand, GitHubIcon } from "./kit";

const FOOT_LINKS = [
  ["/", "The show"],
  ["/#tickets", "Tickets"],
  ["/download", "Download"],
  [`${GITHUB_URL}/releases`, "Releases"],
  ["/privacy", "Privacy"],
  ["/credits", "Credits"],
  ["mailto:hello@amajor.ai", "Contact"],
] as const;

/** The footer every page off the main stage shares. */
export function StageFooter({
  lightsUp,
  onToggleLights,
}: {
  lightsUp: boolean;
  onToggleLights: () => void;
}) {
  return (
    <footer className="sp-foot">
      <div className="bs-wrap sp-foot-row">
        <Brand />
        <nav aria-label="Backstage" className="sp-foot-links">
          {FOOT_LINKS.map(([href, label]) => (
            <a href={href} key={href} onClick={playClick}>
              {label}
            </a>
          ))}
        </nav>
      </div>
      <div className="bs-wrap bs-credits">
        <span className="bs-label">© 2026 A Major. All rights reserved.</span>
        <LightsButton lightsUp={lightsUp} onToggle={onToggleLights} />
      </div>
    </footer>
  );
}

/**
 * The theatre frame for pages off the main stage (download, privacy,
 * credits): the landing page's fonts, colours, nav and house lights
 * around whatever the page puts on.
 */
export function StagePage({
  action,
  children,
}: {
  /** The one button in the nav. */
  action: { href: Route; label: string };
  children: ReactNode;
}) {
  const { theme, lightsUp, toggleLights } = useHouseLights();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div className={`${stageFonts} bs-root`} data-theme={theme ?? undefined}>
      <header className="bs-nav" data-scrolled={scrolled ? "" : undefined}>
        <div className="bs-nav-bar">
          <Brand />
          <span className="bs-nav-spacer" />
          <LightsButton lightsUp={lightsUp} onToggle={toggleLights} />
          <a
            aria-label="Backstage on GitHub"
            className="bs-nav-meta"
            href={GITHUB_URL}
            onClick={playClick}
            rel="noopener"
            target="_blank"
          >
            <GitHubIcon />
          </a>
          <Link
            className="bs-btn bs-btn-sm bs-btn-nav"
            href={action.href}
            onClick={playClick}
          >
            {action.label}
          </Link>
        </div>
      </header>
      <main>{children}</main>
      <StageFooter lightsUp={lightsUp} onToggleLights={toggleLights} />
    </div>
  );
}
