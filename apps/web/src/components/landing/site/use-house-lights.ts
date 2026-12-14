import { useEffect, useState } from "react";
import {
  switchOff as playSwitchOff,
  switchOn as playSwitchOn,
} from "@/lib/sounds";
import { useMediaQuery } from "./use-media-query";

type Theme = "dark" | "light";
// One key for every page, so the lights stay as the visitor left them.
const THEME_KEY = "bs-house-lights";

export interface HouseLights {
  /** Whether the page shows light right now, from the choice or the system. */
  lightsUp: boolean;
  /** The visitor's own choice. Null until they flip the switch. */
  theme: Theme | null;
  toggle: () => void;
}

/** The site's light and dark switch, remembered between visits. */
export function useHouseLights(): HouseLights {
  const systemLight = useMediaQuery("(prefers-color-scheme: light)");
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    const read = () => {
      const saved = window.localStorage.getItem(THEME_KEY);
      setTheme(saved === "dark" || saved === "light" ? saved : null);
    };
    read();
    // Back and Forward can bring a page back from the browser's memory as it
    // was left, so a flip made on another page since would not show. Read the
    // choice again then, and when another tab flips it.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        read();
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === THEME_KEY || event.key === null) {
        read();
      }
    };
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const lightsUp = (theme ?? (systemLight ? "light" : "dark")) === "light";

  const toggle = () => {
    const next: Theme = lightsUp ? "dark" : "light";
    if (next === "light") {
      playSwitchOn();
    } else {
      playSwitchOff();
    }
    setTheme(next);
    window.localStorage.setItem(THEME_KEY, next);
  };

  return { lightsUp, theme, toggle };
}
