import { type PressedKey, shortcutKey } from "@/lib/shortcut-key";

/** One keyboard shortcut. Unset modifier fields are not checked. */
export interface Shortcut {
  /**
   * Keys that trigger it, as `KeyboardEvent.key` names them. A capital letter
   * means with Shift, a small one without it, unless `shift` says so.
   */
  keys: string[];
  /** true: Ctrl or Cmd must be held. */
  mod?: boolean;
  /** true: Shift must be held; false: Shift must not be held. */
  shift?: boolean;
  /** true: no Ctrl, Cmd or Alt may be held. */
  plain?: boolean;
  /** The shortcut is ignored while this is false. Defaults to true. */
  when?: boolean;
  run: () => void;
}

type KeyState = PressedKey & Pick<KeyboardEvent, "shiftKey">;

const CAPITAL = /^[A-Z]$/;
const SMALL = /^[a-z]$/;

/** Shift decides about capitals, not Caps Lock. */
function isKeyOf(e: KeyState, shortcut: Shortcut): boolean {
  const pressed = shortcutKey(e);
  return shortcut.keys.some((key) => {
    if (key !== pressed && key.toLowerCase() !== pressed) {
      return false;
    }
    if (shortcut.shift !== undefined) {
      return true;
    }
    return e.shiftKey ? !SMALL.test(key) : !CAPITAL.test(key);
  });
}

/** Whether a key event triggers the shortcut. */
export function matchesShortcut(e: KeyState, shortcut: Shortcut): boolean {
  if (shortcut.when === false || !isKeyOf(e, shortcut)) {
    return false;
  }
  const mod = e.ctrlKey || e.metaKey;
  if (shortcut.mod && !mod) {
    return false;
  }
  if (shortcut.plain && (mod || e.altKey)) {
    return false;
  }
  return shortcut.shift === undefined || shortcut.shift === e.shiftKey;
}

type CompositionState = Pick<KeyboardEvent, "isComposing" | "keyCode">;

/**
 * True while an IME (Chinese, Japanese, Korean typing) composes text: its Enter
 * confirms a candidate and must not submit. Takes a native or React key event.
 * keyCode 229 catches Safari, which clears isComposing before that keydown.
 */
export function isComposing(
  e: CompositionState | { nativeEvent: CompositionState }
): boolean {
  const native = "nativeEvent" in e ? e.nativeEvent : e;
  return native.isComposing || native.keyCode === 229;
}

/** True when the event comes from a text field, where typing must not trigger shortcuts. */
export function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return (
    el?.tagName === "INPUT" ||
    el?.tagName === "TEXTAREA" ||
    el?.isContentEditable === true
  );
}
