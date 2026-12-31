"use client";

import { DialogContainerContext } from "@repo/ui/dialog-container";
import { type ReactNode, type RefObject, useEffect, useState } from "react";
import "./site-dialogs.css";

/**
 * Dialogs inside open in the site frame, so they wear the site's colours and
 * follow the light switch.
 */
export function SiteDialogs({ children }: { children: ReactNode }) {
  // A new object once the frame is found: a closed dialog reads the frame only
  // when this value changes, and would open outside of it.
  const [site, setSite] = useState<RefObject<HTMLElement | null>>({
    current: null,
  });
  useEffect(() => {
    setSite({ current: document.querySelector<HTMLElement>(".bh") });
  }, []);
  return (
    <DialogContainerContext.Provider value={site}>
      {children}
    </DialogContainerContext.Provider>
  );
}
