import { describe, expect, test } from "bun:test";
import { shortcutFromKeyEvent, shortcutLabel } from "@/capture/shortcuts";

const key = (
  code: string,
  held: Partial<{
    ctrl: boolean;
    alt: boolean;
    shift: boolean;
    meta: boolean;
  }> = {},
  keyName = ""
) => ({
  key: keyName,
  code,
  ctrlKey: held.ctrl ?? false,
  altKey: held.alt ?? false,
  shiftKey: held.shift ?? false,
  metaKey: held.meta ?? false,
});

describe("shortcutLabel", () => {
  test("Alt and the system key read as Option and Cmd on macOS", () => {
    expect(shortcutLabel("Alt+Shift+S", true)).toBe("Option+Shift+S");
    expect(shortcutLabel("Super+Shift+KeyT", true)).toBe("Cmd+Shift+T");
    expect(shortcutLabel("Ctrl+Alt+R", true)).toBe("Control+Option+R");
  });

  test("Alt and Win elsewhere, letters in capitals", () => {
    expect(shortcutLabel("alt+shift+s", false)).toBe("Alt+Shift+S");
    expect(shortcutLabel("Super+Digit3", false)).toBe("Win+3");
    expect(shortcutLabel("CommandOrControl+Shift+R", false)).toBe(
      "Ctrl+Shift+R"
    );
    expect(shortcutLabel("CmdOrCtrl+Shift+R", true)).toBe("Cmd+Shift+R");
  });

  test("named keys read naturally", () => {
    expect(shortcutLabel("PrintScreen", false)).toBe("Print Screen");
    expect(shortcutLabel("Alt+ArrowUp", false)).toBe("Alt+Up");
    expect(shortcutLabel("Ctrl+Num5", false)).toBe("Ctrl+Num 5");
    expect(shortcutLabel("Alt+F5", false)).toBe("Alt+F5");
  });

  test("an unbound shortcut has no label", () => {
    expect(shortcutLabel("", false)).toBe("");
    expect(shortcutLabel("  ", true)).toBe("");
  });
});

describe("shortcutFromKeyEvent", () => {
  test("modifiers and a letter make a shortcut in plugin syntax", () => {
    expect(
      shortcutFromKeyEvent(key("KeyS", { alt: true, shift: true }), false)
    ).toEqual({ kind: "set", shortcut: "Alt+Shift+S" });
    expect(
      shortcutFromKeyEvent(
        key("Digit4", { ctrl: true, alt: true, shift: true }),
        false
      )
    ).toEqual({ kind: "set", shortcut: "Ctrl+Alt+Shift+4" });
    expect(
      shortcutFromKeyEvent(key("KeyR", { meta: true, shift: true }), true)
    ).toEqual({ kind: "set", shortcut: "Shift+Super+R" });
  });

  test("the key comes from the code, so layouts do not matter", () => {
    expect(
      shortcutFromKeyEvent(key("KeyZ", { alt: true }, "y"), false)
    ).toEqual({ kind: "set", shortcut: "Alt+Z" });
    expect(
      shortcutFromKeyEvent(key("ArrowLeft", { ctrl: true }), false)
    ).toEqual({ kind: "set", shortcut: "Ctrl+Left" });
    expect(shortcutFromKeyEvent(key("Numpad7", { alt: true }), false)).toEqual({
      kind: "set",
      shortcut: "Alt+Num7",
    });
  });

  test("only modifiers so far keeps listening and shows them", () => {
    expect(shortcutFromKeyEvent(key("AltLeft", { alt: true }), false)).toEqual({
      kind: "pending",
      preview: "Alt",
    });
    expect(
      shortcutFromKeyEvent(key("ShiftLeft", { alt: true, shift: true }), true)
    ).toEqual({ kind: "pending", preview: "Option+Shift" });
  });

  test("Escape cancels and Backspace clears, without modifiers", () => {
    expect(shortcutFromKeyEvent(key("Escape", {}, "Escape"), false)).toEqual({
      kind: "cancel",
    });
    expect(
      shortcutFromKeyEvent(key("Backspace", {}, "Backspace"), false)
    ).toEqual({ kind: "clear" });
    expect(shortcutFromKeyEvent(key("Delete", {}, "Delete"), true)).toEqual({
      kind: "clear",
    });
  });

  test("a plain or Shift-only letter is refused, so typing never fires it", () => {
    expect(shortcutFromKeyEvent(key("KeyS"), false).kind).toBe("invalid");
    expect(shortcutFromKeyEvent(key("KeyS", { shift: true }), false).kind).toBe(
      "invalid"
    );
  });

  test("function keys and Print Screen may stand alone", () => {
    expect(shortcutFromKeyEvent(key("F9"), false)).toEqual({
      kind: "set",
      shortcut: "F9",
    });
    expect(shortcutFromKeyEvent(key("PrintScreen"), false)).toEqual({
      kind: "set",
      shortcut: "PrintScreen",
    });
    expect(shortcutFromKeyEvent(key("F13", { shift: true }), false)).toEqual({
      kind: "set",
      shortcut: "Shift+F13",
    });
  });

  test("keys the plugin cannot register are refused", () => {
    expect(
      shortcutFromKeyEvent(key("IntlBackslash", { alt: true }), false).kind
    ).toBe("invalid");
    expect(shortcutFromKeyEvent(key("Escape", { alt: true }), false).kind).toBe(
      "invalid"
    );
  });
});
