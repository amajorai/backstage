// Capture shortcuts as text in the global-shortcut plugin's syntax
// ("Alt+Shift+S"): labels for the user, and turning a key press into such a
// text for the shortcut recorder in Settings. Pure: covered by
// `__tests__/shortcuts.test.ts`.

import type { HotkeyEventLike } from "@/studio/recorder/recorder-hotkeys";

/** The order modifiers are written in, in plugin syntax. */
const MODIFIER_ORDER = ["Ctrl", "Alt", "Shift", "Super"] as const;
type Modifier = (typeof MODIFIER_ORDER)[number];

/** Spellings the plugin accepts for each modifier (upper case). */
const MODIFIER_ALIASES: Record<string, Modifier | "CmdOrCtrl"> = {
  CTRL: "Ctrl",
  CONTROL: "Ctrl",
  ALT: "Alt",
  OPTION: "Alt",
  SHIFT: "Shift",
  SUPER: "Super",
  CMD: "Super",
  COMMAND: "Super",
  META: "Super",
  COMMANDORCONTROL: "CmdOrCtrl",
  COMMANDORCTRL: "CmdOrCtrl",
  CMDORCTRL: "CmdOrCtrl",
  CMDORCONTROL: "CmdOrCtrl",
};

const MAC_LABELS: Record<Modifier, string> = {
  Ctrl: "Control",
  Alt: "Option",
  Shift: "Shift",
  Super: "Cmd",
};

const OTHER_LABELS: Record<Modifier, string> = {
  Ctrl: "Ctrl",
  Alt: "Alt",
  Shift: "Shift",
  Super: "Win",
};

/** Key names of the plugin that read better another way. */
const KEY_LABELS: Record<string, string> = {
  ARROWUP: "Up",
  UP: "Up",
  ARROWDOWN: "Down",
  DOWN: "Down",
  ARROWLEFT: "Left",
  LEFT: "Left",
  ARROWRIGHT: "Right",
  RIGHT: "Right",
  PRINTSCREEN: "Print Screen",
  PAGEUP: "Page Up",
  PAGEDOWN: "Page Down",
  ESCAPE: "Esc",
  ESC: "Esc",
  BACKQUOTE: "`",
  BACKSLASH: "\\",
  BRACKETLEFT: "[",
  BRACKETRIGHT: "]",
  COMMA: ",",
  EQUAL: "=",
  MINUS: "-",
  PERIOD: ".",
  QUOTE: "'",
  SEMICOLON: ";",
  SLASH: "/",
};

const KEY_PREFIX = /^KEY([A-Z])$/;
const DIGIT_PREFIX = /^DIGIT(\d)$/;
const NUMPAD_PREFIX = /^NUM(?:PAD)?(\d)$/;

const keyLabel = (token: string): string => {
  const upper = token.toUpperCase();
  const letter = KEY_PREFIX.exec(upper)?.[1];
  if (letter) {
    return letter;
  }
  const digit = DIGIT_PREFIX.exec(upper)?.[1];
  if (digit) {
    return digit;
  }
  const numpad = NUMPAD_PREFIX.exec(upper)?.[1];
  if (numpad) {
    return `Num ${numpad}`;
  }
  if (KEY_LABELS[upper]) {
    return KEY_LABELS[upper];
  }
  return token.length === 1 ? token.toUpperCase() : token;
};

/**
 * A shortcut as the user reads it: Option and Cmd on macOS, Alt and Win
 * elsewhere, letters in capitals. "" stays "" (unbound).
 */
export const shortcutLabel = (shortcut: string, isMac: boolean): string => {
  if (!shortcut.trim()) {
    return "";
  }
  const labels = isMac ? MAC_LABELS : OTHER_LABELS;
  return shortcut
    .split("+")
    .map((raw) => raw.trim())
    .filter(Boolean)
    .map((token) => {
      const modifier = MODIFIER_ALIASES[token.toUpperCase()];
      if (modifier === "CmdOrCtrl") {
        return isMac ? labels.Super : labels.Ctrl;
      }
      return modifier ? labels[modifier] : keyLabel(token);
    })
    .join("+");
};

/** `KeyboardEvent.code` values the plugin spells differently. */
const CODE_TO_KEY: Record<string, string> = {
  Space: "Space",
  Enter: "Enter",
  Tab: "Tab",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  PrintScreen: "PrintScreen",
  Pause: "Pause",
  ScrollLock: "ScrollLock",
  Backquote: "`",
  Backslash: "\\",
  BracketLeft: "[",
  BracketRight: "]",
  Comma: ",",
  Equal: "=",
  Minus: "-",
  Period: ".",
  Quote: "'",
  Semicolon: ";",
  Slash: "/",
  NumpadAdd: "NumAdd",
  NumpadSubtract: "NumSubtract",
  NumpadMultiply: "NumMultiply",
  NumpadDivide: "NumDivide",
  NumpadDecimal: "NumDecimal",
  NumpadEnter: "NumEnter",
};

const MODIFIER_CODES = new Set([
  "ShiftLeft",
  "ShiftRight",
  "ControlLeft",
  "ControlRight",
  "AltLeft",
  "AltRight",
  "MetaLeft",
  "MetaRight",
  "OSLeft",
  "OSRight",
  "CapsLock",
  "Fn",
]);

const LETTER_CODE = /^Key([A-Z])$/;
const DIGIT_CODE = /^Digit(\d)$/;
const NUMPAD_CODE = /^Numpad(\d)$/;
const FUNCTION_CODE = /^F([1-9]|1\d|2[0-4])$/;

/** The plugin's name of the key behind `code`, or null for keys it lacks. */
const keyFromCode = (code: string): string | null => {
  const letter = LETTER_CODE.exec(code)?.[1];
  if (letter) {
    return letter;
  }
  const digit = DIGIT_CODE.exec(code)?.[1];
  if (digit) {
    return digit;
  }
  const numpad = NUMPAD_CODE.exec(code)?.[1];
  if (numpad) {
    return `Num${numpad}`;
  }
  if (FUNCTION_CODE.test(code)) {
    return code;
  }
  return CODE_TO_KEY[code] ?? null;
};

/** Keys that may be bound without Ctrl, Alt or the system key. */
const STANDALONE_KEYS = new Set(["PrintScreen", "Pause", "ScrollLock"]);

export type ShortcutCapture =
  /** Only modifiers held so far; keep listening. */
  | { kind: "pending"; preview: string }
  /** A full shortcut in plugin syntax. */
  | { kind: "set"; shortcut: string }
  /** Escape: stop recording without a change. */
  | { kind: "cancel" }
  /** Backspace or Delete alone: unbind. */
  | { kind: "clear" }
  /** A key that cannot be a system-wide shortcut, with the reason. */
  | { kind: "invalid"; reason: string };

const heldModifiers = (event: HotkeyEventLike): Modifier[] =>
  MODIFIER_ORDER.filter((modifier) => {
    switch (modifier) {
      case "Ctrl":
        return event.ctrlKey;
      case "Alt":
        return event.altKey;
      case "Shift":
        return event.shiftKey;
      default:
        return event.metaKey;
    }
  });

/**
 * What a key press in the shortcut recorder means. A shortcut needs Ctrl,
 * Alt or the system key (Cmd, Win) with a main key, so typing never fires
 * it; F1 to F24 and Print Screen may stand alone.
 */
export const shortcutFromKeyEvent = (
  event: HotkeyEventLike,
  isMac: boolean
): ShortcutCapture => {
  const modifiers = heldModifiers(event);
  const code = event.code ?? "";
  if (modifiers.length === 0 && (code === "Escape" || event.key === "Escape")) {
    return { kind: "cancel" };
  }
  if (
    modifiers.length === 0 &&
    (code === "Backspace" ||
      code === "Delete" ||
      event.key === "Backspace" ||
      event.key === "Delete")
  ) {
    return { kind: "clear" };
  }
  if (MODIFIER_CODES.has(code) || code === "") {
    return {
      kind: "pending",
      preview: shortcutLabel(modifiers.join("+"), isMac),
    };
  }
  const key = keyFromCode(code);
  if (!key) {
    return {
      kind: "invalid",
      reason: "This key cannot be used for a shortcut. Try a letter.",
    };
  }
  const standalone = FUNCTION_CODE.test(code) || STANDALONE_KEYS.has(key);
  const strong = modifiers.some((modifier) => modifier !== "Shift");
  if (!(strong || standalone)) {
    return {
      kind: "invalid",
      reason: `Hold ${isMac ? "Cmd, Option or Control" : "Ctrl or Alt"} with the key, so typing never takes a screenshot.`,
    };
  }
  return { kind: "set", shortcut: [...modifiers, key].join("+") };
};
