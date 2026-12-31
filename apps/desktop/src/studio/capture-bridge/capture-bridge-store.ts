// The main window's side of the capture toolbar: what it knows about the HUD
// window and the takes it started. The recorder itself stays in
// `recorderStore`; this holds only what the recorder has no field for.

import { create } from "zustand";
import type { HudPresentation } from "@/capture/protocol";
import type { DisplayChoice, OverlayMode } from "@/studio/lib/capture-native";
import type { CaptureDisplay } from "@/studio/lib/native";
import {
  type TakeDevices,
  takeDeviceNotice,
} from "@/studio/stores/recorder-store/setup";
import type { RecorderState } from "@/studio/stores/recorder-store/types";

export interface CaptureBridgeState {
  /** The HUD window is on screen (from `capture-hud-visibility`). */
  hudVisible: boolean;
  /** What the visible HUD shows, as it reported; null while hidden. */
  presentation: HudPresentation | null;
  /** The toolbar's source mode. */
  mode: OverlayMode;
  displays: CaptureDisplay[];
  /** Which display recordings take; null until Rust answered. */
  displayChoice: DisplayChoice | null;
  systemAudioSupported: boolean;
  /** Why the last start from the toolbar did not happen, as a sentence. */
  readinessNotice: string | null;
  /** Bumped each time this window asks for the toolbar. */
  toolbarRequest: number;
  /**
   * The current take was started from the toolbar, the overlay or the
   * record shortcut: the HUD shows its countdown, not the record dialog.
   */
  takeFromCapture: boolean;
  /** The overlay shows the dashed outline of the running area take. */
  regionOutline: boolean;
  /** The system-wide key asked to delete the running take: ask first. */
  askDiscard: boolean;
}

export const useCaptureBridgeStore = create<CaptureBridgeState>()(() => ({
  hudVisible: false,
  presentation: null,
  mode: "display",
  displays: [],
  displayChoice: null,
  systemAudioSupported: false,
  readinessNotice: null,
  toolbarRequest: 0,
  takeFromCapture: false,
  regionOutline: false,
  askDiscard: false,
}));

/** True while the visible HUD shows the toolbar (not only a preview). */
export const toolbarOnScreen = (state: CaptureBridgeState): boolean =>
  state.hudVisible && state.presentation === "toolbar";

/** What the bridge keeps when the HUD window comes or goes. */
export const hudVisibilityPatch = (
  visible: boolean
): Partial<CaptureBridgeState> =>
  visible
    ? { hudVisible: true }
    : { hudVisible: false, presentation: null, readinessNotice: null };

/** The setup is complete, so no start is refused for it any more. */
export const clearReadinessNotice = (): void => {
  if (useCaptureBridgeStore.getState().readinessNotice !== null) {
    useCaptureBridgeStore.setState({ readinessNotice: null });
  }
};

type TakeState = TakeDevices & Pick<RecorderState, "status">;

/** What the running take has lost, each as its own sentences. */
const lossesOf = (recorder: TakeState): (string | null | undefined)[] => [
  recorder.phase === "paused" ? recorder.status?.captureLost : null,
  takeDeviceNotice(recorder),
];

/**
 * True when a take has just lost its screen capture, its microphone or its
 * camera and nothing on the screen says so: the toolbar is away and the app
 * is not in front.
 */
export const lossNeedsToolbar = (
  recorder: TakeState,
  previous: TakeState,
  bridge: CaptureBridgeState,
  appInFront: boolean
): boolean => {
  if (appInFront || toolbarOnScreen(bridge)) {
    return false;
  }
  const before = lossesOf(previous);
  return lossesOf(recorder).some(
    (loss, index) => Boolean(loss) && loss !== before[index]
  );
};

/**
 * True when the capture toolbar shows the countdown that is starting, so
 * the record dialog must not come up for it.
 */
export const captureShowsCountdown = (): boolean => {
  const state = useCaptureBridgeStore.getState();
  return state.takeFromCapture || toolbarOnScreen(state);
};
