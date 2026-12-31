// Which key of a shortcut a key press stands for. Pure: covered by
// `__tests__/shortcut-key.test.ts`.

/** The parts of a `KeyboardEvent` the rules read. */
export interface PressedKey {
  key: string;
  code?: string;
  keyCode?: number;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

const LATIN_LETTER = /^[a-z]$/;
const OTHER_SCRIPT = /^(?!\p{Script=Latin})\p{L}$/u;
const LETTER_CODE = /^Key([A-Z])$/;

/** Bracket keys: Cyrillic and Greek keyboards have letters there. */
const BRACKET_CODES: Record<string, string> = {
  BracketLeft: "[",
  BracketRight: "]",
};

/** A letter of a script without Latin letters: Cyrillic, Greek, Hebrew. */
export const isOtherScript = (key: string): boolean => OTHER_SCRIPT.test(key);

/** The letter A to Z the browser counts for the key on every layout. */
export const letterOfKeyCode = (keyCode: number | undefined): string | null =>
  keyCode !== undefined && keyCode >= 65 && keyCode <= 90
    ? String.fromCharCode(keyCode)
    : null;

/**
 * The key as shortcuts name it: letters in lower case, so Caps Lock does not
 * matter. Latin keyboards (AZERTY, Dvorak) keep their own letters; on others
 * the Latin letter printed on the same key counts. With Alt the typed sign
 * counts, because AltGr+C is a letter in Polish and not a shortcut.
 */
export const shortcutKey = (event: PressedKey): string => {
  if (event.key.length !== 1) {
    return event.key;
  }
  const typed = event.key.toLowerCase();
  if (event.altKey || LATIN_LETTER.test(typed)) {
    return typed;
  }
  const counted =
    event.ctrlKey || event.metaKey ? letterOfKeyCode(event.keyCode) : null;
  if (counted) {
    return counted.toLowerCase();
  }
  if (!isOtherScript(typed)) {
    return typed;
  }
  const code = event.code ?? "";
  return (
    LETTER_CODE.exec(code)?.[1].toLowerCase() ?? BRACKET_CODES[code] ?? typed
  );
};
