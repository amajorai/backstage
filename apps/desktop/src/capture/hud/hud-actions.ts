// What the toolbar's buttons and keys do. Commands for the recorder go to
// the main window; the overlay and screenshots are asked of Rust directly.

import { chosenDisplayId } from "@/capture/hud/hud-model";
import {
  type CaptureHudCommand,
  type CaptureHudState,
  sendHudCommand,
} from "@/capture/protocol";
import {
  type OverlayMode,
  screenshotBegin,
  screenshotDisplay,
} from "@/studio/lib/capture-native";

/** Sends a command to the main window; a lost one changes nothing. */
export const send = (command: CaptureHudCommand): void => {
  sendHudCommand(command).catch(() => undefined);
};

/** Switches the source mode; Display also picks its display as the target. */
export const chooseMode = (state: CaptureHudState, mode: OverlayMode): void => {
  send({ type: "setMode", mode });
  const displayId = chosenDisplayId(state.displays, state.target);
  if (mode === "display" && displayId) {
    send({ type: "setTarget", target: { kind: "display", displayId } });
  }
};

/**
 * Record: a display starts at once; a window or an area is picked on the
 * overlay first, which then starts the take.
 */
export const record = async (state: CaptureHudState): Promise<void> => {
  if (state.mode === "display") {
    const displayId = chosenDisplayId(state.displays, state.target);
    if (displayId) {
      send({
        type: "startWithTarget",
        target: { kind: "display", displayId },
      });
    } else {
      send({ type: "start" });
    }
    return;
  }
  await screenshotBegin("record", state.mode);
};

/**
 * Screenshot: the whole display under the cursor in Display mode, else the
 * overlay on a frozen frame (window, area or display).
 */
export const screenshot = async (mode: OverlayMode): Promise<void> => {
  if (mode === "display") {
    await screenshotDisplay();
    return;
  }
  await screenshotBegin("screenshot", mode);
};
