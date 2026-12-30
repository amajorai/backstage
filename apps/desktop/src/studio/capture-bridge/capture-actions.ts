// Main-window actions around the capture windows: show or toggle the
// toolbar from a menu, bring the main window forward, and open a screenshot
// in the image editor.

import { getCurrentWindow } from "@tauri-apps/api/window";
import { readFile } from "@tauri-apps/plugin-fs";
import { toast } from "@yusufceng1z/ding-react";
import { HUD_TOOLBAR_SIZE } from "@/capture/protocol";
import { messageOf } from "@/lib/error-message";
import { fileToDataUrl, getFileNameFromPath } from "@/lib/image-file-utils";
import { logger } from "@/lib/logger";
import { useGalleryStore } from "@/stores/use-gallery-store";
import { useTabsStore } from "@/stores/use-tabs-store";
import {
  toolbarOnScreen,
  useCaptureBridgeStore,
} from "@/studio/capture-bridge/capture-bridge-store";
import { hudHide, hudShow } from "@/studio/lib/capture-native";

const PNG_EXTENSION = /\.png$/i;

/** Logs a failed capture step; outside Tauri every native call fails this way. */
export const logCaptureFailure = (action: string) => (error: unknown) => {
  logger.warn({ err: error }, `[Capture] ${action} failed`);
};

/**
 * Shows the capture toolbar at the bottom centre of the display under the
 * cursor. The HUD measures itself and corrects the size right after.
 */
export const showCaptureToolbar = async (focus: boolean): Promise<void> => {
  useCaptureBridgeStore.setState((state) => ({
    toolbarRequest: state.toolbarRequest + 1,
  }));
  await hudShow({ anchor: "bottom-center", ...HUD_TOOLBAR_SIZE, focus });
};

/** Menus and the palette: hides a visible toolbar, shows it otherwise. */
export const toggleCaptureToolbar = (): void => {
  const action = toolbarOnScreen(useCaptureBridgeStore.getState())
    ? hudHide()
    : showCaptureToolbar(true);
  action.catch((error: unknown) => {
    logCaptureFailure("toolbar toggle")(error);
    toast.error("The capture toolbar could not open", {
      description: messageOf(error),
    });
  });
};

/**
 * Brings the main window to the front, also out of the tray, and restored if
 * it was minimized.
 */
export const focusMainWindow = async (): Promise<void> => {
  const main = getCurrentWindow();
  await main.show().catch(logCaptureFailure("show"));
  await main.unminimize().catch(logCaptureFailure("unminimize"));
  await main.setFocus();
};

/** How long the toolbar shows why a shortcut could not run. */
const PROBLEM_MS = 10_000;

/**
 * Says why a system-wide shortcut could not run: in the main window when the
 * user is looking at it, else on the capture toolbar.
 */
export const reportShortcutProblem = async (message: string): Promise<void> => {
  const main = getCurrentWindow();
  const looking = await main.isFocused().catch(() => false);
  if (looking) {
    toast.error("The shortcut could not run", { description: message });
    return;
  }
  useCaptureBridgeStore.setState({ readinessNotice: message });
  setTimeout(() => {
    if (useCaptureBridgeStore.getState().readinessNotice === message) {
      useCaptureBridgeStore.setState({ readinessNotice: null });
    }
  }, PROBLEM_MS);
  await showCaptureToolbar(false);
};

/**
 * "Edit in Backstage": adds the screenshot to the gallery like a dropped
 * image, opens it in the image editor and brings the main window forward.
 */
export const editScreenshot = async (path: string): Promise<void> => {
  try {
    const dataUrl = await fileToDataUrl(await readFile(path), "image/png");
    const name = getFileNameFromPath(path).replace(PNG_EXTENSION, "");
    const gallery = useGalleryStore.getState();
    const id = await gallery.addThumbnail(dataUrl, name);
    const thumbnail = useGalleryStore
      .getState()
      .thumbnails.find((item) => item.id === id);
    if (thumbnail) {
      useTabsStore.getState().openTab(thumbnail);
    }
    await focusMainWindow().catch(logCaptureFailure("focus"));
  } catch (error) {
    logCaptureFailure("edit screenshot")(error);
    toast.error("The screenshot could not be opened", {
      description: messageOf(error),
    });
  }
};
