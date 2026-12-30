// Keyboard shortcuts of the recorder. Pure: the host maps a key event and
// the recorder phase to one action, so the rules are unit-tested
// (`__tests__/recorder-hotkeys.test.ts`).
//
// The shortcuts below work while a Backstage window has focus. While a
// recording runs, Rust also registers system-wide keys for pause and stop
// (`src-tauri/src/studio/global_hotkeys.rs`, Alt+Shift+P and Alt+Shift+R
// unless Settings, Capture says otherwise, Option+Shift on macOS) and emits `studio-recorder-hotkey` when one is
// pressed; `globalHotkeyAction` maps that to an action. They differ from the
// in-app keys because Ctrl+Shift+P and Ctrl+Shift+R belong to common apps
// (VS Code, browsers) that a system-wide grab would break while recording.

import type { GlobalHotkeys, RecorderHotkeyEvent } from "@/studio/lib/native";
import type { RecorderPhase } from "@/studio/recorder/recorder-phase";

export type RecorderHotkeyAction =
  | "open"
  | "stop"
  | "pause"
  | "resume"
  | "cancelCountdown";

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
 * True for Mod+Shift+R and Mod+Shift+P, held repeats included. The host
 * swallows these in every phase: Ctrl+Shift+R is also the webview's hard
 * reload, which would throw away a take that is being saved.
 */
export const isRecorderShortcut = (
  event: HotkeyEventLike,
  isMac: boolean
): boolean => {
  if (!isChord(event, isMac)) {
    return false;
  }
  const letter = letterOf(event);
  return letter === "r" || letter === "p";
};

/**
 * What a key press does to the recorder, or null when it is not a recorder
 * shortcut in this phase.
 * - Mod+Shift+R: open the record dialog when idle or after a failed take,
 *   stop while recording or paused.
 * - Mod+Shift+P: pause while recording, resume while paused.
 */
export const recorderHotkeyAction = (
  event: HotkeyEventLike,
  phase: RecorderPhase,
  isMac: boolean
): RecorderHotkeyAction | null => {
  if (event.repeat || !isRecorderShortcut(event, isMac)) {
    return null;
  }
  const letter = letterOf(event);
  if (letter === "r") {
    if (phase === "recording" || phase === "paused") {
      return "stop";
    }
    // A take that failed from the recording bar leaves "error" with the
    // dialog closed; opening it again is the way out. In setup and
    // countdown the dialog is up, and saving must finish first.
    return phase === "idle" || phase === "error" ? "open" : null;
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

const ARIA_MODIFIERS: Record<string, string> = {
  Ctrl: "Control",
  Cmd: "Meta",
  Option: "Alt",
};

/**
 * A label such as "Ctrl+Shift+R" or "Option+Shift+P" in the names
 * `aria-keyshortcuts` takes (Control, Alt, Meta).
 */
export const ariaKeyShortcuts = (label: string): string =>
  label
    .split("+")
    .map((part) => ARIA_MODIFIERS[part] ?? part)
    .join("+");

const MAC_USER_AGENT = /Mac/;

/** True on macOS, read from the user agent (no Tauri call needed). */
export const isMacPlatform = (): boolean =>
  typeof navigator !== "undefined" && MAC_USER_AGENT.test(navigator.userAgent);

/**
 * What a system-wide key press does in this phase, or null. The keys are
 * registered from the countdown until the take ends: stop ends a countdown
 * too. A press that arrives in any other phase (a late event after stop)
 * does nothing.
 */
export const globalHotkeyAction = (
  key: RecorderHotkeyEvent["key"],
  phase: RecorderPhase
): Exclude<RecorderHotkeyAction, "open"> | null => {
  if (key === "stop") {
    if (phase === "countdown") {
      return "cancelCountdown";
    }
    return phase === "recording" || phase === "paused" ? "stop" : null;
  }
  if (phase === "recording") {
    return "pause";
  }
  return phase === "paused" ? "resume" : null;
};

/**
 * The keys the recording bar shows: the system-wide key where Backstage holds
 * it, the in-app key where it does not (or when Rust reported no keys).
 */
export const recordingBarHotkeyLabels = (
  inApp: RecorderHotkeyLabels,
  global: GlobalHotkeys | undefined
): RecorderHotkeyLabels => ({
  record: inApp.record,
  pause: global?.pause.available ? global.pause.label : inApp.pause,
  stop: global?.stop.available ? global.stop.label : inApp.stop,
});

/**
 * A sentence for the recording bar when a system-wide key is held by another
 * program, or null when every key is available (or none were reported). The
 * in-app key still works while Backstage has focus.
 */
export const unavailableHotkeyNotice = (
  inApp: RecorderHotkeyLabels,
  global: GlobalHotkeys | undefined
): string | null => {
  if (!global) {
    return null;
  }
  const sentences: string[] = [];
  // A key without a label was cleared by the user, not taken.
  if (global.pause.label && !global.pause.available) {
    sentences.push(
      `${global.pause.label} is used by another program, so pause from other apps is off. ${inApp.pause} pauses while Backstage has focus.`
    );
  }
  if (global.stop.label && !global.stop.available) {
    sentences.push(
      `${global.stop.label} is used by another program, so stop from other apps is off. ${inApp.stop} stops while Backstage has focus.`
    );
  }
  if (global.cancel.label && !global.cancel.available) {
    sentences.push(
      `${global.cancel.label} is used by another program, so deleting the recording with a shortcut is off.`
    );
  }
  return sentences.length > 0 ? sentences.join(" ") : null;
};
