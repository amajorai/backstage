"use client";

import { PolarEmbedCheckout } from "@polar-sh/checkout/embed";
import { Barlow_Condensed, Fraunces, Instrument_Sans } from "next/font/google";
import { useEffect, useState } from "react";
import "@/styles/landing.css";
import {
  download as playDownload,
  switchOff as playSwitchOff,
  switchOn as playSwitchOn,
} from "@/lib/sounds";
import { Acts } from "./acts";
import { Footer, Nav } from "./chrome";
import { CurtainCall, Faq, HouseRules, Tickets } from "./closing";
import { Hero, Programme } from "./hero";
import { DownloadEmailDialog, useGitHubStars, useMediaQuery } from "./kit";

const display = Fraunces({
  subsets: ["latin"],
  style: ["normal", "italic"],
  axes: ["SOFT", "WONK", "opsz"],
  variable: "--font-bs-display",
  display: "swap",
});

const label = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-bs-label",
  display: "swap",
});

const body = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-bs-body",
  display: "swap",
});

type Theme = "dark" | "light";
const THEME_KEY = "bs-house-lights";

export default function LandingPage() {
  const stars = useGitHubStars();
  const systemLight = useMediaQuery("(prefers-color-scheme: light)");
  const [theme, setTheme] = useState<Theme | null>(null);
  const [showDownload, setShowDownload] = useState(false);

  useEffect(() => {
    PolarEmbedCheckout.init();
    const saved = window.localStorage.getItem(THEME_KEY);
    if (saved === "dark" || saved === "light") {
      setTheme(saved);
    }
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

  const openDownload = () => {
    playDownload();
    setShowDownload(true);
  };

  return (
    <div
      className={`${display.variable} ${label.variable} ${body.variable} bs-root`}
      data-theme={theme ?? undefined}
    >
      <Nav
        lightsUp={lightsUp}
        onDownload={openDownload}
        onToggleLights={toggleLights}
        stars={stars}
      />
      <main>
        <Hero onDownload={openDownload} />
        <Programme />
        <Acts />
        <HouseRules />
        <Tickets onDownload={openDownload} />
        <Faq />
        <CurtainCall onDownload={openDownload} />
      </main>
      <Footer lightsUp={lightsUp} onToggleLights={toggleLights} />
      <DownloadEmailDialog onOpenChange={setShowDownload} open={showDownload} />
    </div>
  );
}
