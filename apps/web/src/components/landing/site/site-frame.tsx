"use client";

import type { ReactNode } from "react";
import "./tokens.css";
import "./base.css";
import "./motion.css";
import "./toaster.css";
import { useOnDemand } from "@/lib/use-on-demand";
import { preloadHeadlineFont, stageFonts } from "../fonts";
import { Footer, Nav, type NavCta } from "./chrome";
import { useGitHubStars } from "./use-github-stars";
import { useHouseLights } from "./use-house-lights";

const loadToaster = () =>
  import("@yusufceng1z/ding-react").then((m) => m.Toaster);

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
  // Nothing pops up before the visitor has done something, so the tray comes
  // after the page. A toast sent before that waits in ding and shows then.
  const [Toaster] = useOnDemand(loadToaster, true);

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
      {Toaster ? (
        <Toaster
          position="bottom-center"
          theme={lights.lightsUp ? "light" : "dark"}
        />
      ) : null}
    </div>
  );
}
