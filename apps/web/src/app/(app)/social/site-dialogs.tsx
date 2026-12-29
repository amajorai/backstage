"use client";

import { DialogContainerContext } from "@repo/ui/dialog-container";
import { type ReactNode, useEffect, useRef } from "react";

/**
 * Dialogs inside open in the site frame, so they wear the site's colours and
 * follow the light switch.
 */
export function SiteDialogs({ children }: { children: ReactNode }) {
  const site = useRef<HTMLElement | null>(null);
  useEffect(() => {
    site.current = document.querySelector<HTMLElement>(".bh");
  }, []);
  return (
    <DialogContainerContext.Provider value={site}>
      {children}
    </DialogContainerContext.Provider>
  );
}
