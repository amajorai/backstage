import { getCurrentWindow } from "@tauri-apps/api/window";

/**
 * Resolves when the main window is on screen: at once, or when it comes back
 * from the tray (`show_main` in Rust shows it and then gives it the focus).
 */
export const windowShown = async (): Promise<void> => {
  const main = getCurrentWindow();
  if (await main.isVisible()) {
    return;
  }
  let back = (): void => undefined;
  const focused = new Promise<void>((resolve) => {
    back = resolve;
  });
  const stop = await main.onFocusChanged(({ payload }) => {
    if (payload) {
      back();
    }
  });
  try {
    // It may have come back before the listener was there.
    if (!(await main.isVisible())) {
      await focused;
    }
  } finally {
    stop();
  }
};
