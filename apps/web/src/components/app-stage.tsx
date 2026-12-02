"use client";

import type { ReactNode } from "react";
import "@/styles/landing.css";
import "@/styles/stage-pages.css";
import { stageFonts } from "@/components/landing/fonts";
import { useHouseLights } from "@/components/landing/house-lights";
import { StageFooter } from "@/components/landing/stage-page";
import Header from "./header";

/**
 * The account pages (sign in, dashboard, after checkout) in the same theatre
 * as the rest of the site: fonts, colours, house lights and footer.
 */
export function AppStage({ children }: { children: ReactNode }) {
  const { theme, lightsUp, toggleLights } = useHouseLights();

  return (
    <div
      className={`${stageFonts} bs-root ap-root`}
      data-theme={theme ?? undefined}
    >
      <Header lightsUp={lightsUp} onToggleLights={toggleLights} />
      <main className="ap-main">{children}</main>
      <StageFooter lightsUp={lightsUp} onToggleLights={toggleLights} />
    </div>
  );
}
