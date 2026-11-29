import { describe, expect, test } from "bun:test";
import {
  type HotkeyEventLike,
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

  test("Ctrl+Shift+R does nothing while the dialog or saving owns the recorder", () => {
    for (const phase of ["setup", "countdown", "finishing", "error"] as const) {
      expect(recorderHotkeyAction(key("r"), phase, false)).toBeNull();
    }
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

  test("the physical key counts on other layouts", () => {
    // AZERTY or Cyrillic: `key` is another letter, `code` is still KeyR.
    expect(recorderHotkeyAction(key("r", { key: "К" }), "idle", false)).toBe(
      "open"
    );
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
