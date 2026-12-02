"use client";

import { Lightbulb, LightbulbOff } from "lucide-react";
import { useEffect, useState } from "react";
import { switchOff as playSwitchOff, switchOn as playSwitchOn } from "@/lib/sounds";
import { useMediaQuery } from "./kit";

export type Theme = "dark" | "light";
// Shared with the landing page, so the house lights stay as the visitor left them.
const THEME_KEY = "bs-house-lights";

/**
 * The house lights for pages off the main stage: the saved choice, or the
 * system setting until the visitor flips the switch.
 */
export function useHouseLights() {
  const systemLight = useMediaQuery("(prefers-color-scheme: light)");
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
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

  return { theme, lightsUp, toggleLights };
}

export function LightsButton({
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
