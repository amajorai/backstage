import { useSyncExternalStore } from "react";

/**
 * A phone: narrower than the md breakpoint (768px). The iPad mini is 744px
 * wide in portrait, so from 744px up a touch screen counts as an iPad and
 * keeps the desktop popovers, menus and dialogs; there only a window driven
 * by a mouse or trackpad counts as a phone. A phone gets bottom drawers.
 */
export const MOBILE_BREAKPOINT = 768;

/** The narrowest iPad: the mini in portrait. */
export const TABLET_MIN_WIDTH = 744;

export const MOBILE_QUERY = `(max-width: ${TABLET_MIN_WIDTH - 1}px), (max-width: ${MOBILE_BREAKPOINT - 1}px) and (pointer: fine)`;

function subscribe(onChange: () => void) {
  const mql = window.matchMedia(MOBILE_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

function getSnapshot() {
  return window.matchMedia(MOBILE_QUERY).matches;
}

// The server has no window, so it renders the desktop parts. Closed
// overlays render the same trigger either way, so when the browser picks
// the phone parts right after hydration nothing on screen changes.
function getServerSnapshot() {
  return false;
}

/** True on a phone-width window. Safe to call during server rendering. */
export function useIsMobile() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
