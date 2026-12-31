// The messages between the main window and the two capture windows (the
// toolbar "HUD" and the selection overlay). TypeScript only: Rust never reads
// them. The recorder lives in the main window's JS, so the capture windows
// show a snapshot of it (`capture-hud-state`) and drive it with commands
// (`capture-hud-command`); they never record anything themselves.

import { emit, emitTo, listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { DisplayChoice, OverlayMode } from "@/studio/lib/capture-native";
import type { CaptureDisplay, CaptureTarget } from "@/studio/lib/native";
import type { RecorderPhase } from "@/studio/recorder/recorder-phase";
import type { DeviceOption } from "@/studio/recorder/use-media-devices";

export const CAPTURE_HUD_STATE_EVENT = "capture-hud-state";
export const CAPTURE_HUD_COMMAND_EVENT = "capture-hud-command";

/** Label of the main window, where the recorder runs. */
export const MAIN_WINDOW = "main";

/**
 * Size of the idle toolbar on one display in logical px, measured, for a show
 * before the HUD measured itself (it then resizes the window to fit).
 */
export const HUD_TOOLBAR_SIZE = { width: 860, height: 82 } as const;

/** What the HUD window shows: the toolbar, or only a screenshot preview. */
export type HudPresentation = "toolbar" | "preview";

/** The inputs of `displayElapsedMs`, so the HUD runs the clock on its own. */
export interface HudElapsedInputs {
  /** Recorded time in the last native status. */
  statusElapsedMs: number;
  /** `Date.now()` when that status arrived. */
  receivedAtMs: number;
  running: boolean;
  /** Countdown head that is trimmed from the take. */
  headMs: number;
}

/** Shortcut labels as shown to the user; "" when a key is unbound. */
export interface HudHotkeyLabels {
  pause: string;
  stop: string;
  /** Deletes the running take, after a question. */
  cancel: string;
  record: string;
  toggleToolbar: string;
  screenshotArea: string;
  screenshotDisplay: string;
  screenshotWindow: string;
}

/** A serializable snapshot of the recorder for the capture windows. */
export interface CaptureHudState {
  phase: RecorderPhase;
  /** The toolbar's source mode. */
  mode: OverlayMode;
  target: CaptureTarget | null;
  fps: 30 | 60;
  countdownRemaining: number;
  cameras: DeviceOption[];
  microphones: DeviceOption[];
  /** null is off, "" the system default. */
  cameraDeviceId: string | null;
  microphoneDeviceId: string | null;
  /** The microphone is open, so a running take records it. */
  microphoneLive: boolean;
  systemAudio: boolean;
  /** Recording the computer's sound is possible here (Windows). */
  systemAudioSupported: boolean;
  elapsed: HudElapsedInputs;
  droppingFrames: boolean;
  actionError: string | null;
  /** Something to know that does not stop anything, as sentences. */
  notice: string | null;
  hotkeys: HudHotkeyLabels;
  displays: CaptureDisplay[];
  /** Which display recordings take; null until Rust answered. */
  displayChoice: DisplayChoice | null;
  /** Ask whether to delete the running take (its system-wide key). */
  askDiscard: boolean;
  /** Show the preview card after a screenshot (capture setting). */
  showPreview: boolean;
  /**
   * Bumped each time the main window asks for the toolbar (menu, palette),
   * so a HUD that shows only a preview switches to the toolbar.
   */
  toolbarRequest: number;
}

export type CaptureHudCommand =
  /** Asks the main window for the current state. */
  | { type: "hello" }
  | { type: "setTarget"; target: CaptureTarget | null }
  | { type: "setMode"; mode: OverlayMode }
  /** Remembers the display to record; null for the one under the pointer. */
  | { type: "setDisplay"; displayId: string | null }
  | { type: "setCamera"; deviceId: string | null }
  | { type: "setMicrophone"; deviceId: string | null }
  | { type: "setSystemAudio"; on: boolean }
  /** Records the toolbar's current choice. */
  | { type: "start" }
  | { type: "startWithTarget"; target: CaptureTarget }
  | { type: "cancelCountdown" }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "stop" }
  | { type: "restart" }
  | { type: "discard" }
  /** The answer "Keep recording" to `askDiscard`. */
  | { type: "keepTake" }
  | { type: "openApp" }
  | { type: "editScreenshot"; path: string }
  /** What the HUD shows now; "preview" must not open the camera. */
  | { type: "hudPresentation"; presentation: HudPresentation | null };

/** Capture window to main window. */
export const sendHudCommand = (command: CaptureHudCommand): Promise<void> =>
  emitTo(MAIN_WINDOW, CAPTURE_HUD_COMMAND_EVENT, command);

/** Main window: every command of the capture windows. */
export const onHudCommand = (
  handler: (command: CaptureHudCommand) => void
): Promise<UnlistenFn> =>
  listen<CaptureHudCommand>(CAPTURE_HUD_COMMAND_EVENT, (event) =>
    handler(event.payload)
  );

/** Main window to both capture windows. */
export const publishHudState = (state: CaptureHudState): Promise<void> =>
  emit(CAPTURE_HUD_STATE_EVENT, state);

/** Capture windows: every recorder snapshot. */
export const onHudState = (
  handler: (state: CaptureHudState) => void
): Promise<UnlistenFn> =>
  listen<CaptureHudState>(CAPTURE_HUD_STATE_EVENT, (event) =>
    handler(event.payload)
  );

/**
 * Subscribes once a listener promise settles and returns a sync cleanup
 * that also covers an unmount before the promise resolved. Outside Tauri
 * (tests, a browser preview) there is no event bus and nothing happens.
 */
export const subscribe = (listening: Promise<UnlistenFn>): (() => void) => {
  let disposed = false;
  let unlisten: UnlistenFn | null = null;
  listening
    .then((stop) => {
      if (disposed) {
        stop();
      } else {
        unlisten = stop;
      }
    })
    .catch(() => undefined);
  return () => {
    disposed = true;
    unlisten?.();
  };
};
