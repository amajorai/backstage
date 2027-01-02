"use client";

import { attachDrawerTouch } from "@repo/ui/drawer-touch";
import { useSidebar } from "fumadocs-ui/components/sidebar/base";
import { useEffect, useRef } from "react";

/** The panels that styles/phone-drawers.css turns into bottom drawers. */
const MENU = "#nd-sidebar-mobile";
const CONTENTS = "[data-toc-popover-content]";
const PANELS = `${MENU}, .bs-search, ${CONTENTS}, [data-radix-popper-content-wrapper] > [role="dialog"]`;
/** A phone, as in phone-drawers.css. */
const PHONE = "(max-width: 743px), (max-width: 767px) and (pointer: fine)";

/** The bar at the top of a drawer. It only shows on a phone. */
function addHandle(panel: HTMLElement) {
  const handle = document.createElement("button");
  handle.type = "button";
  handle.className = "bs-drawer-handle";
  handle.dataset.drawerHandle = "";
  panel.prepend(handle);
  return handle;
}

/**
 * Lets the docs' phone drawers be pulled up and down like the website's and
 * the app's. Fumadocs draws the panels, so they are found as they appear.
 */
export function PhoneDrawers() {
  const { setOpen } = useSidebar();
  const closeMenu = useRef(() => setOpen(false));
  useEffect(() => {
    closeMenu.current = () => setOpen(false);
  }, [setOpen]);

  useEffect(() => {
    const phone = window.matchMedia(PHONE);
    const known = new Map<HTMLElement, () => void>();

    function close(panel: HTMLElement) {
      if (panel.matches(MENU)) {
        closeMenu.current();
      } else if (panel.matches(CONTENTS)) {
        panel
          .closest("[data-toc-popover]")
          ?.querySelector<HTMLElement>("[data-toc-popover-trigger]")
          ?.click();
      } else {
        panel.dispatchEvent(
          new KeyboardEvent("keydown", { bubbles: true, key: "Escape" })
        );
      }
    }

    function find() {
      for (const [panel, forget] of known) {
        if (!panel.isConnected) {
          forget();
          known.delete(panel);
        }
      }
      for (const panel of document.querySelectorAll<HTMLElement>(PANELS)) {
        if (known.has(panel)) {
          continue;
        }
        const handle = addHandle(panel);
        const detach = attachDrawerTouch(panel, {
          close: () => close(panel),
          enabled: () => phone.matches,
        });
        known.set(panel, () => {
          detach();
          handle.remove();
        });
      }
    }

    const page = new MutationObserver(find);
    page.observe(document.body, { childList: true, subtree: true });
    find();
    return () => {
      page.disconnect();
      for (const forget of known.values()) {
        forget();
      }
    };
  }, []);

  return null;
}
