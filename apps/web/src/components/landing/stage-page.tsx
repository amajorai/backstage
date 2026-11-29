"use client";

import { Lightbulb, LightbulbOff } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import "@/styles/landing.css";
import "@/styles/stage-pages.css";
import {
  click as playClick,
  switchOff as playSwitchOff,
  switchOn as playSwitchOn,
} from "@/lib/sounds";
import { GITHUB_URL } from "./content";
import { stageFonts } from "./fonts";
import { Brand, GitHubIcon, useMediaQuery } from "./kit";

type Theme = "dark" | "light";
// Shared with the landing page, so the house lights stay as the visitor left them.
const THEME_KEY = "bs-house-lights";

const FOOT_LINKS = [
  ["/", "The show"],
  ["/#tickets", "Tickets"],
  ["/download", "Download"],
  [`${GITHUB_URL}/releases`, "Releases"],
  ["mailto:hello@amajor.ai", "Contact"],
] as const;

function LightsButton({
  lightsUp,
  onToggle,
}: {
  lightsUp: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      aria-label={
        lightsUp ? "Dim the house lights" : "Bring up the house lights"
      }
      aria-pressed={lightsUp}
      className="bs-nav-meta"
      onClick={onToggle}
      type="button"
    >
      {lightsUp ? (
        <Lightbulb aria-hidden="true" size={16} />
      ) : (
        <LightbulbOff aria-hidden="true" size={16} />
      )}
      <span className="bs-lights-word">House lights</span>
    </button>
  );
}

/**
 * The theatre frame for pages off the main stage (download
 * page): the landing page's fonts, colours, nav and house lights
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
  const systemLight = useMediaQuery("(prefers-color-scheme: light)");
  const [theme, setTheme] = useState<Theme | null>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem(THEME_KEY);
    if (saved === "dark" || saved === "light") {
      setTheme(saved);
    }
    const onScroll = () => setScrolled(window.scrollY > 40);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const lightsUp = (theme ?? (systemLight ? "light" : "dark")) === "light";

  const toggleLights = () => {
    const next: Theme = lightsUp ? "dark" : "light";
    if (next === "light") {
      playSwitchOn();
    } else {
      playSwitchOff();
    }
    setTheme(next);
    window.localStorage.setItem(THEME_KEY, next);
  };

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
          <LightsButton lightsUp={lightsUp} onToggle={toggleLights} />
        </div>
      </footer>
    </div>
  );
}
