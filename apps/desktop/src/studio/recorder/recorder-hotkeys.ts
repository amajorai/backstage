// Keyboard shortcuts of the recorder. Pure: the host maps a key event and
// the recorder phase to one action, so the rules are unit-tested
// (`__tests__/recorder-hotkeys.test.ts`).
//
// The shortcuts work while a Backstage window has focus. System-wide
// shortcuts would need the global shortcut plugin, which is not a
// dependency of the app.

import type { RecorderPhase } from "@/studio/recorder/recorder-phase";

export type RecorderHotkeyAction = "open" | "stop" | "pause" | "resume";

/** The parts of a `KeyboardEvent` the rules read. */
export interface HotkeyEventLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  repeat?: boolean;
}

export interface RecorderHotkeyLabels {
  record: string;
  pause: string;
  stop: string;
}

const letterOf = (event: HotkeyEventLike): string => {
  // `code` stays "KeyR" on every keyboard layout; `key` is the fallback.
  if (event.code?.startsWith("Key")) {
    return event.code.slice(3).toLowerCase();
  }
  return event.key.toLowerCase();
};

/**
 * Ctrl+Shift (Cmd+Shift on macOS) plus a letter, nothing else held.
 * The other modifier must be up, so Ctrl+Cmd+Shift+R does nothing.
 */
const isChord = (event: HotkeyEventLike, isMac: boolean): boolean => {
  const primary = isMac ? event.metaKey : event.ctrlKey;
  const other = isMac ? event.ctrlKey : event.metaKey;
  return primary && !other && event.shiftKey && !event.altKey;
};

/**
 * What a key press does to the recorder, or null when it is not a recorder
 * shortcut in this phase.
 * - Mod+Shift+R: open the record dialog when idle, stop while recording or paused.
 * - Mod+Shift+P: pause while recording, resume while paused.
 */
export const recorderHotkeyAction = (
  event: HotkeyEventLike,
  phase: RecorderPhase,
  isMac: boolean
): RecorderHotkeyAction | null => {
  if (event.repeat || !isChord(event, isMac)) {
    return null;
  }
  const letter = letterOf(event);
  if (letter === "r") {
    if (phase === "recording" || phase === "paused") {
      return "stop";
    }
    // The dialog is already up in setup, countdown and error; saving blocks.
    return phase === "idle" ? "open" : null;
  }
  if (letter === "p") {
    if (phase === "recording") {
      return "pause";
    }
    return phase === "paused" ? "resume" : null;
  }
  return null;
};

/** The labels shown in menus, tooltips and the recording bar. */
export const recorderHotkeyLabels = (isMac: boolean): RecorderHotkeyLabels => {
  const mod = isMac ? "Cmd" : "Ctrl";
  return {
    record: `${mod}+Shift+R`,
    pause: `${mod}+Shift+P`,
    stop: `${mod}+Shift+R`,
  };
};

/** True on macOS, read from the user agent (no Tauri call needed). */
export const isMacPlatform = (): boolean =>
  typeof navigator !== "undefined" && /Mac/.test(navigator.userAgent);
