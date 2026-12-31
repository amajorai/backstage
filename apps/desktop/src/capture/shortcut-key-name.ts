// The name of a pressed key in the global-shortcut plugin's syntax. Pure:
// covered by `__tests__/shortcuts.test.ts`.
//
// The name is the letter on the key, on every keyboard layout: Windows and
// Linux register it as that letter, and on a Mac Rust looks up where the
// letter is (`shortcut_layout.rs`). A key whose sign has no name there, such
// as Ü, is refused: it would be saved and shown as another key.

import { isOtherScript, letterOfKeyCode } from "@/lib/shortcut-key";
import type { HotkeyEventLike } from "@/studio/recorder/recorder-hotkeys";

/** Keys that are the same on every layout and that the plugin names. */
const FIXED_KEYS: Record<string, string> = {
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
  NumpadAdd: "NumAdd",
  NumpadSubtract: "NumSubtract",
  NumpadMultiply: "NumMultiply",
  NumpadDivide: "NumDivide",
  NumpadDecimal: "NumDecimal",
  NumpadEnter: "NumEnter",
};

/** The punctuation keys: place on a US keyboard, sign, sign with Shift. */
const SIGNS: Record<string, { sign: string; shifted: string }> = {
  Backquote: { sign: "`", shifted: "~" },
  Backslash: { sign: "\\", shifted: "|" },
  BracketLeft: { sign: "[", shifted: "{" },
  BracketRight: { sign: "]", shifted: "}" },
  Comma: { sign: ",", shifted: "<" },
  Equal: { sign: "=", shifted: "+" },
  Minus: { sign: "-", shifted: "_" },
  Period: { sign: ".", shifted: ">" },
  Quote: { sign: "'", shifted: '"' },
  Semicolon: { sign: ";", shifted: ":" },
  Slash: { sign: "/", shifted: "?" },
};

/** `KeyboardEvent.keyCode` of the same keys: what Windows registers. */
const SIGN_KEY_CODES: Record<number, string> = {
  186: "Semicolon",
  187: "Equal",
  188: "Comma",
  189: "Minus",
  190: "Period",
  191: "Slash",
  192: "Backquote",
  219: "BracketLeft",
  220: "Backslash",
  221: "BracketRight",
  222: "Quote",
};

const LETTER_CODE = /^Key([A-Z])$/;
const TYPED_LETTER = /^[a-z]$/i;
const DIGIT_CODE = /^Digit(\d)$/;
const NUMPAD_CODE = /^Numpad(\d)$/;
const FUNCTION_CODE = /^F([1-9]|1\d|2[0-4])$/;

export const isFunctionKey = (code: string): boolean =>
  FUNCTION_CODE.test(code);

const letterName = (event: HotkeyEventLike): string | null => {
  // Before the typed sign: Option+S types ß on a Mac, AltGr+E types €.
  const counted = letterOfKeyCode(event.keyCode);
  if (counted) {
    return counted;
  }
  if (TYPED_LETTER.test(event.key)) {
    return event.key.toUpperCase();
  }
  const signHidden = event.key.length !== 1 || isOtherScript(event.key);
  return signHidden ? (LETTER_CODE.exec(event.code ?? "")?.[1] ?? null) : null;
};

const signName = (event: HotkeyEventLike, isMac: boolean): string | null => {
  const counted = SIGN_KEY_CODES[event.keyCode ?? 0];
  if (event.key === "Dead" && !counted) {
    return null;
  }
  const place = counted ?? event.code ?? "";
  const named = SIGNS[place];
  if (!named) {
    return null;
  }
  if (event.key === named.sign || event.key === named.shifted) {
    return named.sign;
  }
  // The sign itself is not to be seen here. The key is taken when it is also
  // in the place it has on a US keyboard.
  const signHidden =
    event.key.length !== 1 ||
    isOtherScript(event.key) ||
    (isMac && event.altKey);
  return signHidden && place === event.code ? named.sign : null;
};

/** The plugin's name of the pressed key, or null for keys it lacks. */
export const shortcutKeyName = (
  event: HotkeyEventLike,
  isMac: boolean
): string | null => {
  const code = event.code ?? "";
  if (isFunctionKey(code)) {
    return code;
  }
  const numpad = NUMPAD_CODE.exec(code)?.[1];
  if (numpad) {
    return `Num${numpad}`;
  }
  return (
    FIXED_KEYS[code] ??
    // The digit row has the digits on every layout, on AZERTY with Shift.
    DIGIT_CODE.exec(code)?.[1] ??
    letterName(event) ??
    signName(event, isMac)
  );
};
