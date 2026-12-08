import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect } from "react";

const BACKDROP =
  '[data-slot="dialog-overlay"], [data-slot="alert-dialog-overlay"]';
/** The header row, when the tab bar is not there to measure. */
const HEADER_FALLBACK_PX = 48;

/**
 * True for a press on the backdrop of a dialog, over the header row. A press
 * on the dialog itself, or lower on the backdrop, is not one.
 */
export const isBackdropHeaderPress = (
  target: EventTarget | null,
  clientY: number,
  headerBottom: number
): boolean =>
  target instanceof Element &&
  target.matches(BACKDROP) &&
  clientY <= headerBottom;

/**
 * The tab bar is what moves the window, and it lies under the backdrop while
 * a dialog is open. For that time a press on the backdrop over the header
 * moves the window instead, so a window with Settings open can still be put
 * somewhere else. The window buttons float above the backdrop on their own.
 */
export function useDialogWindowDrag(): void {
  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== 0) {
        return;
      }
      const headerBottom =
        document.querySelector(".bs-tab-bar")?.getBoundingClientRect().bottom ??
        HEADER_FALLBACK_PX;
      if (!isBackdropHeaderPress(event.target, event.clientY, headerBottom)) {
        return;
      }
      getCurrentWindow()
        .startDragging()
        .catch(() => undefined);
    };
    window.addEventListener("mousedown", onMouseDown, true);
    return () => window.removeEventListener("mousedown", onMouseDown, true);
  }, []);
}
