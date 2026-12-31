import { describe, expect, test } from "bun:test";
import {
  ariaKeyShortcuts,
  type HotkeyEventLike,
  isRecorderShortcut,
  recorderHotkeyAction,
  recorderHotkeyLabels,
} from "@/studio/recorder/recorder-hotkeys";

const key = (
  letter: string,
  patch: Partial<HotkeyEventLike> = {}
): HotkeyEventLike => ({
  key: letter.toUpperCase(),
  code: `Key${letter.toUpperCase()}`,
  ctrlKey: true,
  metaKey: false,
  shiftKey: true,
  altKey: false,
  ...patch,
});

describe("recorderHotkeyAction on Windows and Linux", () => {
  test("Ctrl+Shift+R opens when idle and stops while live", () => {
    expect(recorderHotkeyAction(key("r"), "idle", false)).toBe("open");
    expect(recorderHotkeyAction(key("r"), "recording", false)).toBe("stop");
    expect(recorderHotkeyAction(key("r"), "paused", false)).toBe("stop");
  });

  test("Ctrl+Shift+R does nothing during a countdown or while a take is saved", () => {
    for (const phase of ["countdown", "finishing"] as const) {
      expect(recorderHotkeyAction(key("r"), phase, false)).toBeNull();
    }
  });

  test("Ctrl+Shift+R opens the dialog while the toolbar is on the screen", () => {
    // The toolbar keeps the recorder in "setup" with no dialog up.
    expect(recorderHotkeyAction(key("r"), "setup", false)).toBe("open");
  });

  test("Ctrl+Shift+R opens the dialog again after a take failed", () => {
    // A failure from the recording bar leaves "error" with no dialog up.
    expect(recorderHotkeyAction(key("r"), "error", false)).toBe("open");
  });

  test("Ctrl+Shift+P pauses and resumes, nothing otherwise", () => {
    expect(recorderHotkeyAction(key("p"), "recording", false)).toBe("pause");
    expect(recorderHotkeyAction(key("p"), "paused", false)).toBe("resume");
    expect(recorderHotkeyAction(key("p"), "idle", false)).toBeNull();
  });

  test("other chords and held repeats are ignored", () => {
    expect(
      recorderHotkeyAction(key("r", { shiftKey: false }), "idle", false)
    ).toBeNull();
    expect(
      recorderHotkeyAction(key("r", { altKey: true }), "idle", false)
    ).toBeNull();
    expect(
      recorderHotkeyAction(key("r", { metaKey: true }), "idle", false)
    ).toBeNull();
    expect(
      recorderHotkeyAction(key("r", { repeat: true }), "recording", false)
    ).toBeNull();
    expect(recorderHotkeyAction(key("t"), "idle", false)).toBeNull();
  });

  test("the letter on the key counts on other layouts", () => {
    // Cyrillic: the key types К, but R is printed on it too.
    expect(recorderHotkeyAction(key("r", { key: "К" }), "idle", false)).toBe(
      "open"
    );
    // Dvorak: R is where a US keyboard has O, and L is where it has P.
    expect(
      recorderHotkeyAction(key("r", { code: "KeyO" }), "idle", false)
    ).toBe("open");
    expect(
      recorderHotkeyAction(key("l", { code: "KeyP" }), "recording", false)
    ).toBeNull();
    // No code (synthetic event): the key is used.
    expect(
      recorderHotkeyAction(key("r", { code: undefined }), "idle", false)
    ).toBe("open");
  });
});

describe("recorderHotkeyAction on macOS", () => {
  test("Cmd replaces Ctrl, and Ctrl alone is not the chord", () => {
    const cmd = key("r", { ctrlKey: false, metaKey: true });
    expect(recorderHotkeyAction(cmd, "idle", true)).toBe("open");
    expect(recorderHotkeyAction(key("r"), "idle", true)).toBeNull();
  });
});

describe("recorderHotkeyLabels", () => {
  test("names the modifier of the platform", () => {
    expect(recorderHotkeyLabels(false)).toEqual({
      record: "Ctrl+Shift+R",
      pause: "Ctrl+Shift+P",
      stop: "Ctrl+Shift+R",
    });
    expect(recorderHotkeyLabels(true).record).toBe("Cmd+Shift+R");
  });
});

describe("isRecorderShortcut", () => {
  test("is true for the two chords in any phase, repeats included", () => {
    expect(isRecorderShortcut(key("r"), false)).toBe(true);
    expect(isRecorderShortcut(key("p"), false)).toBe(true);
    // Held down: still swallowed, so the webview never hard-reloads.
    expect(isRecorderShortcut(key("r", { repeat: true }), false)).toBe(true);
    expect(
      isRecorderShortcut(key("r", { ctrlKey: false, metaKey: true }), true)
    ).toBe(true);
  });

  test("leaves every other key to the app", () => {
    expect(isRecorderShortcut(key("t"), false)).toBe(false);
    expect(isRecorderShortcut(key("r", { shiftKey: false }), false)).toBe(
      false
    );
    expect(isRecorderShortcut(key("r", { altKey: true }), false)).toBe(false);
    expect(isRecorderShortcut(key("r"), true)).toBe(false);
  });
});

describe("ariaKeyShortcuts", () => {
  test("uses the modifier names of aria-keyshortcuts", () => {
    expect(ariaKeyShortcuts("Ctrl+Shift+R")).toBe("Control+Shift+R");
    expect(ariaKeyShortcuts("Cmd+Shift+P")).toBe("Meta+Shift+P");
    expect(ariaKeyShortcuts("Option+Shift+P")).toBe("Alt+Shift+P");
    expect(ariaKeyShortcuts("Alt+Shift+R")).toBe("Alt+Shift+R");
  });
});
