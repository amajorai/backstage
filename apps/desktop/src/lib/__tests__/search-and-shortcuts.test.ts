import { describe, expect, test } from "bun:test";
import { matchSearchHistory } from "@/lib/search-history-match";
import {
  isComposing,
  isEditableTarget,
  matchesShortcut,
  type Shortcut,
} from "@/lib/shortcut-match";

describe("matchSearchHistory", () => {
  const history = ["Cats", "car wash", "dogs"];

  test("returns nothing while history is turned off", () => {
    expect(matchSearchHistory(history, "ca", false)).toEqual({
      suggestion: "",
      ghostText: "",
      items: [],
    });
  });

  test("an empty query lists all history with no suggestion", () => {
    expect(matchSearchHistory(history, "", true)).toEqual({
      suggestion: "",
      ghostText: "",
      items: history,
    });
  });

  test("suggests the first prefix match and lists substring matches", () => {
    expect(matchSearchHistory(history, "CA", true)).toEqual({
      suggestion: "Cats",
      ghostText: "ts",
      items: ["Cats", "car wash"],
    });
    expect(matchSearchHistory(history, "og", true)).toEqual({
      suggestion: "",
      ghostText: "",
      items: ["dogs"],
    });
  });
});

const key = (k: string, mods: Partial<KeyboardEvent> = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});
const noop = () => undefined;

describe("matchesShortcut", () => {
  test("mod accepts Ctrl or Cmd and rejects neither", () => {
    const s: Shortcut = { keys: ["a"], mod: true, run: noop };
    expect(matchesShortcut(key("a", { ctrlKey: true }), s)).toBe(true);
    expect(matchesShortcut(key("a", { metaKey: true }), s)).toBe(true);
    expect(matchesShortcut(key("a"), s)).toBe(false);
  });

  test("shift true or false is enforced, unset is ignored", () => {
    const needsShift: Shortcut = {
      keys: ["E"],
      mod: true,
      shift: true,
      run: noop,
    };
    const noShift: Shortcut = {
      keys: ["e"],
      mod: true,
      shift: false,
      run: noop,
    };
    expect(
      matchesShortcut(key("E", { ctrlKey: true, shiftKey: true }), needsShift)
    ).toBe(true);
    expect(matchesShortcut(key("E", { ctrlKey: true }), needsShift)).toBe(
      false
    );
    expect(
      matchesShortcut(key("e", { ctrlKey: true, shiftKey: true }), noShift)
    ).toBe(false);
    const any: Shortcut = { keys: ["Delete", "Backspace"], run: noop };
    expect(matchesShortcut(key("Backspace", { shiftKey: true }), any)).toBe(
      true
    );
  });

  test("plain rejects Ctrl, Cmd and Alt", () => {
    const s: Shortcut = { keys: ["/"], plain: true, run: noop };
    expect(matchesShortcut(key("/"), s)).toBe(true);
    expect(matchesShortcut(key("/", { altKey: true }), s)).toBe(false);
    expect(matchesShortcut(key("/", { metaKey: true }), s)).toBe(false);
  });

  test("when false disables the shortcut and other keys never match", () => {
    expect(
      matchesShortcut(key("Escape"), {
        keys: ["Escape"],
        when: false,
        run: noop,
      })
    ).toBe(false);
    expect(matchesShortcut(key("x"), { keys: ["Escape"], run: noop })).toBe(
      false
    );
  });
});

describe("isEditableTarget", () => {
  test("is true for inputs, textareas and contenteditable elements", () => {
    expect(
      isEditableTarget({ tagName: "INPUT" } as unknown as EventTarget)
    ).toBe(true);
    expect(
      isEditableTarget({ tagName: "TEXTAREA" } as unknown as EventTarget)
    ).toBe(true);
    expect(
      isEditableTarget({
        tagName: "DIV",
        isContentEditable: true,
      } as unknown as EventTarget)
    ).toBe(true);
    expect(
      isEditableTarget({ tagName: "BUTTON" } as unknown as EventTarget)
    ).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});

describe("isComposing", () => {
  test("is true while an IME composes, for native and React events", () => {
    expect(isComposing({ isComposing: true, keyCode: 13 })).toBe(true);
    // Safari clears isComposing before the confirming Enter but sends 229
    expect(isComposing({ isComposing: false, keyCode: 229 })).toBe(true);
    expect(
      isComposing({ nativeEvent: { isComposing: true, keyCode: 229 } })
    ).toBe(true);
  });

  test("is false for a plain Enter", () => {
    expect(isComposing({ isComposing: false, keyCode: 13 })).toBe(false);
    expect(
      isComposing({ nativeEvent: { isComposing: false, keyCode: 13 } })
    ).toBe(false);
  });
});
