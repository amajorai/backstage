import { toast } from "@yusufceng1z/ding-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  type Box,
  findToastPlace,
  HOME,
  type ToastPlace,
} from "@/components/ui/toast-place";

/** The dialogs in front; one with another dialog over it does not count. */
const DIALOGS = ["dialog", "alert-dialog", "drawer", "sheet"]
  .map(
    (kind) =>
      `[data-slot="${kind}-content"]:not([data-nested-dialog-open], [data-closed], [data-state="closed"])`
  )
  .join(",");
const CONTROLS =
  'button, a[href], input, select, textarea, [role="button"], [role="slider"], [role="switch"], [role="tab"]';
const TOASTS = ".tst:not([data-phase=closing], [data-phase=exit]) .tst-body";
/** Space between two toasts (`--tst-gap`). */
const TOAST_GAP = 8;

/** What an open or closed dialog changes on itself. */
const DIALOG_STATES = [
  "data-closed",
  "data-nested-dialog-open",
  "data-open",
  "data-state",
];

function visibleDialogs(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(DIALOGS)].filter(
    (dialog) =>
      // The dialog of a tab that is out of sight has no size or is hidden
      dialog.offsetWidth > 0 && getComputedStyle(dialog).visibility !== "hidden"
  );
}

/** The part of each control that shows inside its dialog. */
function controlsIn(dialogs: HTMLElement[]): Box[] {
  return dialogs.flatMap((dialog) => {
    const frame = dialog.getBoundingClientRect();
    return [...dialog.querySelectorAll(CONTROLS)].map((control) => {
      const box = control.getBoundingClientRect();
      return {
        bottom: Math.min(box.bottom, frame.bottom),
        left: Math.max(box.left, frame.left),
        right: Math.min(box.right, frame.right),
        top: Math.max(box.top, frame.top),
      };
    });
  });
}

function measure(dialogs: HTMLElement[], toasts: HTMLElement[]): ToastPlace {
  if (dialogs.length === 0) {
    return HOME;
  }
  return findToastPlace({
    controls: () => controlsIn(dialogs),
    dialogs: dialogs.map((dialog) => dialog.getBoundingClientRect()),
    trayHeight:
      toasts.reduce((sum, body) => sum + body.offsetHeight + TOAST_GAP, 0) -
      TOAST_GAP,
    window: { height: window.innerHeight, width: window.innerWidth },
  });
}

const isSame = (a: ToastPlace, b: ToastPlace) =>
  a.low === b.low && a.position === b.position && a.strip === b.strip;

/** Calls back with the place at once and whenever something moved. */
function watchPlace(onPlace: (place: ToastPlace) => void): () => void {
  const watched = new Set<Element>();
  let frame = 0;
  const look = () => {
    frame = 0;
    const dialogs = visibleDialogs();
    const toasts = [...document.querySelectorAll<HTMLElement>(TOASTS)];
    for (const element of [...dialogs, ...toasts]) {
      if (!watched.has(element)) {
        watched.add(element);
        sizes.observe(element);
      }
    }
    onPlace(measure(dialogs, toasts));
  };
  const lookSoon = () => {
    frame ||= requestAnimationFrame(look);
  };
  const sizes = new ResizeObserver(lookSoon);
  const tree = new MutationObserver(lookSoon);
  tree.observe(document.body, {
    attributeFilter: DIALOG_STATES,
    childList: true,
    subtree: true,
  });
  // A dialog grows or slides in, and its buttons scroll
  const moves = ["animationend", "scroll", "transitionend"];
  for (const move of moves) {
    document.addEventListener(move, lookSoon, true);
  }
  window.addEventListener("resize", lookSoon);
  look();
  return () => {
    cancelAnimationFrame(frame);
    sizes.disconnect();
    tree.disconnect();
    for (const move of moves) {
      document.removeEventListener(move, lookSoon, true);
    }
    window.removeEventListener("resize", lookSoon);
  };
}

const hasToasts = () => toast.getState().toasts.length > 0;

/** Where the toasts go now. Nothing is watched while there is no toast. */
export function useToastPlace(): ToastPlace {
  const isShown = useSyncExternalStore(toast.subscribe, hasToasts, hasToasts);
  const [place, setPlace] = useState(HOME);
  useEffect(
    () =>
      isShown
        ? watchPlace((next) =>
            setPlace((now) => (isSame(now, next) ? now : next))
          )
        : undefined,
    [isShown]
  );
  return place;
}
