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
  keyName = "",
  keyCode?: number
) => ({
  key: keyName,
  code,
  keyCode,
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

  test("keys that are the same on every layout come from the code", () => {
    expect(
      shortcutFromKeyEvent(key("ArrowLeft", { ctrl: true }), false)
    ).toEqual({ kind: "set", shortcut: "Ctrl+Left" });
    expect(shortcutFromKeyEvent(key("Numpad7", { alt: true }), false)).toEqual({
      kind: "set",
      shortcut: "Alt+Num7",
    });
  });

  // Name, code, typed sign, keyCode, and the key that has to be saved.
  test.each([
    ["French A", "KeyQ", "a", 65, "A"],
    ["French M", "Semicolon", "m", 77, "M"],
    ["French comma", "KeyM", ",", 188, ","],
    ["French 1", "Digit1", "&", 49, "1"],
    ["German Z", "KeyY", "z", 90, "Z"],
    ["German Y without a keyCode", "KeyZ", "y", undefined, "Y"],
    ["German minus", "Slash", "-", 189, "-"],
    ["German E as AltGr+E", "KeyE", "€", 69, "E"],
    ["Dvorak quote", "KeyQ", "'", 222, "'"],
    ["Russian", "KeyS", "ы", 83, "S"],
    ["Russian on Linux", "KeyS", "ы", 0, "S"],
    ["US semicolon with Shift", "Semicolon", ":", 186, ";"],
  ])("the key that was pressed is saved: %s", (_name, code, typed, keyCode, saved) => {
    expect(
      shortcutFromKeyEvent(
        key(code, { ctrl: true, alt: true }, typed, keyCode),
        false
      )
    ).toEqual({ kind: "set", shortcut: `Ctrl+Alt+${saved}` });
  });

  test("on a Mac Option types another sign, the key still counts", () => {
    const option = { alt: true, shift: true };
    const saved = (code: string, typed: string, keyCode: number) =>
      shortcutFromKeyEvent(key(code, option, typed, keyCode), true);
    expect(saved("KeyS", "Í", 83)).toEqual({
      kind: "set",
      shortcut: "Alt+Shift+S",
    });
    // French: the A key is where a US keyboard has Q.
    expect(saved("KeyQ", "Æ", 65)).toEqual({
      kind: "set",
      shortcut: "Alt+Shift+A",
    });
    expect(saved("Comma", "¯", 188)).toEqual({
      kind: "set",
      shortcut: "Alt+Shift+,",
    });
  });

  test("a key without a name is refused, not saved as another one", () => {
    const kind = (code: string, typed: string, keyCode?: number) =>
      shortcutFromKeyEvent(key(code, { ctrl: true }, typed, keyCode), false)
        .kind;
    // German Ü on Windows and on Linux, the German ^, Danish Æ.
    expect(kind("BracketLeft", "ü", 186)).toBe("invalid");
    expect(kind("BracketLeft", "ü", 0)).toBe("invalid");
    expect(kind("Backquote", "Dead", 220)).toBe("invalid");
    expect(kind("Semicolon", "æ", 186)).toBe("invalid");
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
