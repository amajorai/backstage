"use client";

import { Toaster } from "@yusufceng1z/ding-react";
import type { ReactNode } from "react";
import "./tokens.css";
import "./base.css";
import "./motion.css";
import "./toaster.css";
import { preloadHeadlineFont, stageFonts } from "../fonts";
import { Footer, Nav, type NavCta } from "./chrome";
import { useGitHubStars } from "./use-github-stars";
import { useHouseLights } from "./use-house-lights";

/**
 * The frame around every page of the site: its fonts, palette and house
 * lights, with the nav above and the footer below whatever the page shows,
 * and the tray its toasts pop out of.
 */
export function SiteFrame({
  cta,
  children,
}: {
  /** The one button in the nav. */
  cta: NavCta;
  children: ReactNode;
}) {
  preloadHeadlineFont();
  const lights = useHouseLights();
  const stars = useGitHubStars();

  return (
    <div
      className={`${stageFonts} bh`}
      data-dialog-container="window"
      data-theme={lights.theme ?? undefined}
    >
      {/* Lets keyboard users jump past the nav; styled in index.css. */}
      <a className="bh-btn bh-skip" data-look="ink" data-size="sm" href="#main">
        Skip to content
      </a>
      <Nav cta={cta} lights={lights} stars={stars} />
      <main id="main">{children}</main>
      <Footer lights={lights} />
      <Toaster
        position="bottom-center"
        theme={lights.lightsUp ? "light" : "dark"}
      />
    </div>
  );
}
