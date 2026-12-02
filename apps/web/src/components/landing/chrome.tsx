"use client";

import { Lightbulb, LightbulbOff } from "lucide-react";
import { useEffect, useState } from "react";
import { click as playClick } from "@/lib/sounds";
import { GITHUB_URL } from "./content";
import { Brand, GitHubIcon } from "./kit";

const NAV_LINKS = [
  ["#programme", "Programme"],
  ["#act-4", "The crew"],
  ["#tickets", "Tickets"],
  ["#faq", "FAQ"],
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

export function Nav({
  stars,
  lightsUp,
  onToggleLights,
  onDownload,
}: {
  stars: string | null;
  lightsUp: boolean;
  onToggleLights: () => void;
  onDownload: () => void;
}) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className="bs-nav" data-scrolled={scrolled ? "" : undefined}>
      <div className="bs-nav-bar">
        <Brand />
        <nav aria-label="Sections" className="bs-nav-links">
          {NAV_LINKS.map(([href, label]) => (
            <a
              className="bs-nav-link"
              href={href}
              key={href}
              onClick={playClick}
            >
              {label}
            </a>
          ))}
        </nav>
        <span className="bs-nav-spacer" />
        <LightsButton lightsUp={lightsUp} onToggle={onToggleLights} />
        <a
          aria-label="Backstage on GitHub"
          className="bs-nav-meta bs-nav-stars"
          href={GITHUB_URL}
          onClick={playClick}
          rel="noopener"
          target="_blank"
        >
          <GitHubIcon />
          {stars ? <span>{stars}</span> : null}
        </a>
        <button
          className="bs-btn bs-btn-sm bs-btn-nav"
          onClick={onDownload}
          type="button"
        >
          Download
        </button>
      </div>
    </header>
  );
}

const SHOW_LINKS = [
  ["#act-1", "Screen recorder"],
  ["#act-2", "Video editor"],
  ["#act-3", "Thumbnail maker"],
  ["#act-4", "AI agents"],
  ["#tickets", "Pricing"],
  ["/download", "Download"],
] as const;

const SOURCE_LINKS = [
  [GITHUB_URL, "GitHub"],
  [`${GITHUB_URL}/releases`, "Releases"],
  [`${GITHUB_URL}/issues`, "Issues"],
  [`${GITHUB_URL}/blob/master/LICENSE`, "License"],
] as const;

const COMPANY_LINKS = [
  ["https://amajor.ai", "A Major"],
  ["mailto:hello@amajor.ai", "Contact"],
  ["https://twitter.com/amajor_ai", "X"],
  ["/privacy", "Privacy"],
  ["/credits", "Credits"],
] as const;

export function Footer({
  lightsUp,
  onToggleLights,
}: {
  lightsUp: boolean;
  onToggleLights: () => void;
}) {
  return (
    <footer className="bs-footer">
      <div className="bs-wrap">
        <div className="bs-footer-grid">
          <div>
            <Brand />
            <p className="bs-footer-blurb">
              Record, cut and design in one studio, with agents on call. Built
              by{" "}
              <a href="https://amajor.ai" onClick={playClick}>
                A Major
              </a>
              .
            </p>
          </div>
          <div className="bs-footer-col">
            <h4 className="bs-label">The show</h4>
            {SHOW_LINKS.map(([href, label]) => (
              <a href={href} key={href} onClick={playClick}>
                {label}
              </a>
            ))}
          </div>
          <div className="bs-footer-col">
            <h4 className="bs-label">Open source</h4>
            {SOURCE_LINKS.map(([href, label]) => (
              <a
                href={href}
                key={href}
                onClick={playClick}
                rel="noopener"
                target="_blank"
              >
                {label}
              </a>
            ))}
          </div>
          <div className="bs-footer-col">
            <h4 className="bs-label">Company</h4>
            {COMPANY_LINKS.map(([href, label]) => (
              <a
                href={href}
                key={href}
                onClick={playClick}
                rel="noopener"
                target={href.startsWith("http") ? "_blank" : undefined}
              >
                {label}
              </a>
            ))}
          </div>
        </div>
        <div className="bs-credits">
          <span className="bs-label">© 2026 A Major. All rights reserved.</span>
          <LightsButton lightsUp={lightsUp} onToggle={onToggleLights} />
        </div>
      </div>
    </footer>
  );
}
