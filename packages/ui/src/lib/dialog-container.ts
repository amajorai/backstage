import { createContext, type RefObject, useContext } from "react";

/**
 * Lets a pane host its dialogs inside itself instead of over the whole
 * window. Dialog and AlertDialog both read it.
 */
export const DialogContainerContext =
  createContext<RefObject<HTMLElement | null> | null>(null);

function getActiveDialogContainer() {
  if (typeof document === "undefined") {
    return undefined;
  }
  // In a split view several panes are on screen; the dialog belongs to the
  // one with the focus.
  const focused = document.querySelectorAll<HTMLElement>(
    "[data-pane-focused='true'] [data-dialog-container='active']"
  );
  if (focused.length > 0) {
    return focused.item(focused.length - 1) ?? undefined;
  }
  const containers = document.querySelectorAll<HTMLElement>(
    "[data-dialog-container='active']"
  );
  return containers.item(containers.length - 1) ?? undefined;
}

/**
 * Where a dialog mounts: the container passed in, else the pane from
 * context, else the active pane on screen, else the document body.
 */
export function useDialogContainer<T>(container?: T) {
  const containerRef = useContext(DialogContainerContext);
  return (
    container ??
    (containerRef?.current
      ? (containerRef as RefObject<HTMLElement | null>)
      : getActiveDialogContainer())
  );
}

/** True when dialogs mount inside a pane, so they sit absolute, not fixed. */
export function useHasDialogContainer() {
  const containerRef = useContext(DialogContainerContext);
  return Boolean(containerRef?.current || getActiveDialogContainer());
}

/** The dimmed backdrop behind a dialog, placed to match its container. */
export function dialogOverlayClassName(insideContainer: boolean) {
  return [
    "data-open:fade-in-0 data-closed:fade-out-0 right-0 bottom-0 left-0 isolate z-50 bg-black/30 duration-100 data-closed:animate-out data-open:animate-in supports-backdrop-filter:backdrop-blur-sm",
    insideContainer
      ? "absolute top-0 rounded-[inherit]"
      : "fixed top-[var(--titlebar-height,0px)]",
  ];
}
