import { describe, expect, test } from "bun:test";
import { type PressedKey, shortcutKey } from "@/lib/shortcut-key";
import { matchesShortcut, type Shortcut } from "@/lib/shortcut-match";

const ctrl = (key: string, patch: Partial<PressedKey> = {}) => ({
  key,
  ctrlKey: true,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...patch,
});

describe("shortcutKey", () => {
  test("Latin layouts keep their own letters", () => {
    // AZERTY: Z is where a US keyboard has W. Dvorak: K is where it has V.
    expect(shortcutKey(ctrl("z", { code: "KeyW", keyCode: 90 }))).toBe("z");
    expect(shortcutKey(ctrl("k", { code: "KeyV", keyCode: 75 }))).toBe("k");
    // Dvorak has a quote where a US keyboard has Q: that is no Ctrl+Q.
    expect(shortcutKey(ctrl("'", { code: "KeyQ", keyCode: 222 }))).toBe("'");
    expect(shortcutKey(ctrl("ü", { code: "BracketLeft" }))).toBe("ü");
  });

  test("Cyrillic, Greek and Hebrew use the Latin letter on the key", () => {
    expect(shortcutKey(ctrl("я", { code: "KeyZ" }))).toBe("z");
    expect(shortcutKey(ctrl("Л", { code: "KeyK" }))).toBe("k");
    expect(shortcutKey(ctrl("ζ", { code: "KeyZ" }))).toBe("z");
    expect(shortcutKey(ctrl("'", { code: "KeyW", keyCode: 87 }))).toBe("w");
    expect(
      shortcutKey(ctrl("х", { ctrlKey: false, code: "BracketLeft" }))
    ).toBe("[");
  });

  test("a sign typed without Ctrl stays that sign", () => {
    // Hebrew: the slash is on the key with Q.
    const typed = { ctrlKey: false, code: "KeyQ", keyCode: 81 };
    expect(shortcutKey(ctrl("/", typed))).toBe("/");
  });

  test("AltGr types a letter and is no shortcut", () => {
    // Polish: AltGr+C types ć, and Windows reports AltGr as Ctrl+Alt.
    const altGr = { altKey: true, code: "KeyC", keyCode: 67 };
    expect(shortcutKey(ctrl("ć", altGr))).toBe("ć");
  });

  test("Caps Lock does not matter, and named keys keep their name", () => {
    expect(shortcutKey(ctrl("W"))).toBe("w");
    expect(shortcutKey(ctrl("Tab"))).toBe("Tab");
  });
});

describe("matchesShortcut on other layouts", () => {
  const run = () => undefined;
  const selectAll: Shortcut = { keys: ["a"], mod: true, run };

  test("Ctrl+A works with Caps Lock and on a Russian keyboard", () => {
    expect(matchesShortcut(ctrl("A"), selectAll)).toBe(true);
    expect(matchesShortcut(ctrl("ф", { code: "KeyA" }), selectAll)).toBe(true);
  });

  test("Shift still tells two shortcuts apart", () => {
    const shifted = { ...ctrl("A"), shiftKey: true };
    expect(matchesShortcut(shifted, selectAll)).toBe(false);
    // Caps Lock and Shift together type a small letter.
    expect(matchesShortcut({ ...shifted, key: "a" }, selectAll)).toBe(false);
    expect(matchesShortcut(shifted, { ...selectAll, keys: ["A"] })).toBe(true);
  });
});
