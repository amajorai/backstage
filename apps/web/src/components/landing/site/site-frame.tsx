"use client";

import type { ReactNode } from "react";
import { Toaster } from "sileo";
import "./tokens.css";
import "./base.css";
import { stageFonts } from "../fonts";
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
  const lights = useHouseLights();
  const stars = useGitHubStars();

  return (
    <div className={`${stageFonts} bh`} data-theme={lights.theme ?? undefined}>
      <Nav cta={cta} lights={lights} stars={stars} />
      <main>{children}</main>
      <Footer lights={lights} />
      <Toaster
        offset={24}
        position="bottom-center"
        theme={lights.lightsUp ? "light" : "dark"}
      />
    </div>
  );
}
