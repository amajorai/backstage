// What the capture windows do when the recorder moves on: the toolbar comes
// up for a countdown or a loss that nothing else shows, the overlay goes, and
// the recorder setup opens or closes with what is on the screen. Every call
// goes through `FollowRecorderDeps`, so `__tests__/follow-recorder.test.ts`
// drives the rules with fakes.

import {
  type CaptureBridgeState,
  lossNeedsToolbar,
  toolbarOnScreen,
} from "@/studio/capture-bridge/capture-bridge-store";
import type { RecorderState } from "@/studio/stores/recorder-store/types";

export interface FollowRecorderDeps {
  bridge: () => CaptureBridgeState;
  setBridge: (patch: Partial<CaptureBridgeState>) => void;
  /** The record dialog is open. */
  recorderOpen: () => boolean;
  /** The main window has the keyboard. */
  appInFront: () => boolean;
  /** Shows the toolbar without taking the keyboard. */
  showToolbar: () => Promise<void>;
  overlayHide: () => Promise<void>;
  overlaySetPassthrough: (passthrough: boolean) => Promise<void>;
  /** Opens or closes the recorder setup for the HUD's visibility. */
  syncSetup: () => void;
  logFailure: (action: string) => (error: unknown) => void;
}

export type FollowRecorder = (
  state: RecorderState,
  previous: RecorderState
) => void;

export const createRecorderFollower = (
  deps: FollowRecorderDeps
): FollowRecorder => {
  const showToolbar = (): void => {
    deps.showToolbar().catch(deps.logFailure("toolbar show"));
  };

  const hideOverlay = (): void => {
    deps
      .overlayHide()
      .then(() => deps.overlaySetPassthrough(false))
      .catch(deps.logFailure("overlay hide"));
  };

  /** A countdown began, from any of the places that start a take. */
  const begin = (): void => {
    const bridge = deps.bridge();
    deps.setBridge({ readinessNotice: null });
    if (!bridge.regionOutline) {
      // A picker that is still open could not start anything any more.
      hideOverlay();
    }
    // Started by the shortcut while the toolbar was away: the HUD shows its
    // countdown.
    if (bridge.takeFromCapture && !toolbarOnScreen(bridge)) {
      showToolbar();
    }
  };

  /** Ends what a capture take left behind once it is over (or cancelled). */
  const end = (): void => {
    const { regionOutline, takeFromCapture } = deps.bridge();
    if (regionOutline) {
      hideOverlay();
    }
    if (regionOutline || takeFromCapture) {
      deps.setBridge({ takeFromCapture: false, regionOutline: false });
    }
  };

  return (state, previous) => {
    if (lossNeedsToolbar(state, previous, deps.bridge(), deps.appInFront())) {
      showToolbar();
    }
    const { phase } = state;
    if (phase === previous.phase) {
      return;
    }
    if (
      deps.bridge().askDiscard &&
      phase !== "recording" &&
      phase !== "paused"
    ) {
      deps.setBridge({ askDiscard: false });
    }
    if (phase === "countdown") {
      begin();
      return;
    }
    const cancelled = phase === "setup" && previous.phase === "countdown";
    if (cancelled || phase === "idle" || phase === "error") {
      end();
    }
    if (cancelled) {
      // The toolbar may have been hidden during the countdown.
      deps.syncSetup();
    }
    if (phase === "idle" && previous.phase !== "setup" && deps.recorderOpen()) {
      // The dialog came up while a take ran or was saved, and can record now.
      state.openSetup();
    }
  };
};
