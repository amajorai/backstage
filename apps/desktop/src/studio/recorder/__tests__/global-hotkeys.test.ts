import { describe, expect, test } from "bun:test";
import type { GlobalHotkeys } from "@/studio/lib/native";
import {
  globalHotkeyAction,
  recorderHotkeyLabels,
  recordingBarHotkeyLabels,
  unavailableHotkeyNotice,
} from "@/studio/recorder/recorder-hotkeys";
import type { RecorderPhase } from "@/studio/recorder/recorder-phase";

const IN_APP = recorderHotkeyLabels(false);

const hotkeys = (pause: boolean, stop: boolean): GlobalHotkeys => ({
  pause: { label: "Alt+Shift+P", available: pause },
  stop: { label: "Alt+Shift+R", available: stop },
  cancel: { label: "Alt+Shift+X", available: true },
});

const OTHER_PHASES: RecorderPhase[] = ["idle", "setup", "finishing", "error"];

describe("globalHotkeyAction", () => {
  test("the pause key pauses a running take and resumes a paused one", () => {
    expect(globalHotkeyAction("pause", "recording")).toBe("pause");
    expect(globalHotkeyAction("pause", "paused")).toBe("resume");
  });

  test("the stop key stops a running or paused take", () => {
    expect(globalHotkeyAction("stop", "recording")).toBe("stop");
    expect(globalHotkeyAction("stop", "paused")).toBe("stop");
  });

  test("the stop key ends a countdown, the pause key leaves it", () => {
    expect(globalHotkeyAction("stop", "countdown")).toBe("cancelCountdown");
    expect(globalHotkeyAction("pause", "countdown")).toBeNull();
  });

  test("a late press outside a take does nothing", () => {
    for (const phase of OTHER_PHASES) {
      expect(globalHotkeyAction("pause", phase)).toBeNull();
      expect(globalHotkeyAction("stop", phase)).toBeNull();
    }
  });
});

describe("recordingBarHotkeyLabels", () => {
  test("shows the system-wide keys Backstage holds", () => {
    expect(recordingBarHotkeyLabels(IN_APP, hotkeys(true, true))).toEqual({
      record: "Ctrl+Shift+R",
      pause: "Alt+Shift+P",
      stop: "Alt+Shift+R",
    });
  });

  test("falls back to the in-app key for a key another program holds", () => {
    expect(recordingBarHotkeyLabels(IN_APP, hotkeys(false, true))).toEqual({
      record: "Ctrl+Shift+R",
      pause: "Ctrl+Shift+P",
      stop: "Alt+Shift+R",
    });
  });

  test("without a report the in-app keys stay", () => {
    expect(recordingBarHotkeyLabels(IN_APP, undefined)).toEqual(IN_APP);
  });
});

describe("unavailableHotkeyNotice", () => {
  test("is null when every key is available or nothing was reported", () => {
    expect(unavailableHotkeyNotice(IN_APP, hotkeys(true, true))).toBeNull();
    expect(unavailableHotkeyNotice(IN_APP, undefined)).toBeNull();
  });

  test("names the taken key and the in-app key that still works", () => {
    expect(unavailableHotkeyNotice(IN_APP, hotkeys(true, false))).toBe(
      "Alt+Shift+R is used by another program, so stop from other apps is off. Ctrl+Shift+R stops while Backstage has focus."
    );
  });

  test("a cleared key is not called taken", () => {
    const cleared = { label: "", available: false };
    expect(
      unavailableHotkeyNotice(IN_APP, {
        pause: cleared,
        stop: cleared,
        cancel: cleared,
      })
    ).toBeNull();
  });

  test("names the taken key that deletes the recording", () => {
    expect(
      unavailableHotkeyNotice(IN_APP, {
        ...hotkeys(true, true),
        cancel: { label: "Alt+Shift+X", available: false },
      })
    ).toBe(
      "Alt+Shift+X is used by another program, so deleting the recording with a shortcut is off."
    );
  });

  test("names both keys when both are taken", () => {
    const notice = unavailableHotkeyNotice(IN_APP, hotkeys(false, false));
    expect(notice).toContain("Alt+Shift+P is used by another program");
    expect(notice).toContain("Alt+Shift+R is used by another program");
    expect(notice).toContain("Ctrl+Shift+P pauses");
  });
});
