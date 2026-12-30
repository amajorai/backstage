// What the capture toolbar shows for a recorder snapshot, and the small
// conversions its controls need. Pure: covered by `__tests__/hud-model.test.ts`.

import type { HudElapsedInputs } from "@/capture/protocol";
import type { DisplayChoice, OverlayMode } from "@/studio/lib/capture-native";
import type { CaptureDisplay, CaptureTarget } from "@/studio/lib/native";
import type { RecorderPhase } from "@/studio/recorder/recorder-phase";
import { displayElapsedMs } from "@/studio/recorder/recording-math";
import { SYSTEM_DEFAULT_DEVICE } from "@/studio/stores/recorder-store/setup";

export type HudView = "idle" | "countdown" | "live" | "finishing";

/** The toolbar face for a recorder phase. */
export const hudViewOf = (phase: RecorderPhase): HudView => {
  switch (phase) {
    case "countdown":
      return "countdown";
    case "recording":
    case "paused":
      return "live";
    case "finishing":
      return "finishing";
    default:
      return "idle";
  }
};

/** Recorded time to show now, run on locally between native statuses. */
export const hudElapsedMs = (
  elapsed: HudElapsedInputs,
  nowMs: number
): number =>
  displayElapsedMs({
    elapsedMs: elapsed.statusElapsedMs,
    receivedAtMs: elapsed.receivedAtMs,
    nowMs,
    running: elapsed.running,
    headMs: elapsed.headMs,
  });

/** The toolbar mode a recorder target belongs to. */
export const modeOfTarget = (target: CaptureTarget): OverlayMode => {
  switch (target.kind) {
    case "window":
      return "window";
    case "region":
      return "area";
    default:
      return "display";
  }
};

/**
 * The display the Display mode records: the chosen one while it still
 * exists, else the primary display, else the first. null without displays.
 */
export const chosenDisplayId = (
  displays: readonly CaptureDisplay[],
  target: CaptureTarget | null
): string | null => {
  if (
    target?.kind === "display" &&
    displays.some((display) => display.id === target.displayId)
  ) {
    return target.displayId;
  }
  return (
    displays.find((display) => display.isPrimary)?.id ?? displays[0]?.id ?? null
  );
};

/** Short name of a display: "Main display" or "Display 2". */
export const displayName = (display: CaptureDisplay, index: number): string =>
  display.isPrimary ? "Main display" : `Display ${index + 1}`;

/** What the toolbar's display button says for the remembered choice. */
export const displayChoiceLabel = (
  displays: readonly CaptureDisplay[],
  choice: DisplayChoice | null
): string => {
  const index = displays.findIndex((display) => display.id === choice?.chosen);
  const chosen = displays[index];
  return chosen ? displayName(chosen, index) : "Under the pointer";
};

/** "Display 2, 2560 × 1440" with "Main display" for the primary one. */
export const displayLabel = (display: CaptureDisplay, index: number): string =>
  `${displayName(display, index)}, ${display.width} × ${display.height}`;

/** `<select>` values of the device pickers; real device ids never look like these. */
export const DEVICE_OFF = "device:off";
export const DEVICE_DEFAULT = "device:default";

export const deviceSelectValue = (deviceId: string | null): string => {
  if (deviceId === null) {
    return DEVICE_OFF;
  }
  return deviceId === SYSTEM_DEFAULT_DEVICE ? DEVICE_DEFAULT : deviceId;
};

export const deviceFromSelectValue = (value: string): string | null => {
  if (value === DEVICE_OFF) {
    return null;
  }
  return value === DEVICE_DEFAULT ? SYSTEM_DEFAULT_DEVICE : value;
};

const PATH_SEPARATOR = /[/\\]/;

/** The file name of an absolute path. */
export const fileNameOf = (path: string): string =>
  path.split(PATH_SEPARATOR).pop() ?? path;

/** How long a screenshot preview stays when not hovered. */
export const PREVIEW_DISMISS_MS = 8000;
