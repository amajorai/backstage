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

/**
 * For a dialog of the whole window, such as Settings: it and every dialog
 * opened from inside it mount on the document body, over the panes, instead
 * of inside the pane on screen. Pass it to `DialogContainerContext.Provider`.
 */
export const WINDOW_DIALOG_CONTAINER: RefObject<HTMLElement | null> = {
  get current() {
    return typeof document === "undefined" ? null : document.body;
  },
  set current(_container) {
    // Always the document body.
  },
};

/** True when dialogs mount inside a pane, so they sit absolute, not fixed. */
export function useHasDialogContainer() {
  const containerRef = useContext(DialogContainerContext);
  const container = containerRef?.current ?? getActiveDialogContainer();
  return Boolean(container) && container !== document.body;
}

/**
 * The dimmed backdrop behind a dialog. It covers the whole window, the tab
 * bar and page header included, even when the dialog itself sits in a pane:
 * fixed escapes the pane, as long as nothing between them sets a transform,
 * filter or contain. The app keeps its own header controls under it (see
 * bs-over-drag in the desktop app's index.css).
 */
export function dialogOverlayClassName() {
  return "data-open:fade-in-0 data-closed:fade-out-0 fixed inset-0 isolate z-50 bg-black/30 duration-100 data-closed:animate-out data-open:animate-in supports-backdrop-filter:backdrop-blur-sm";
}
