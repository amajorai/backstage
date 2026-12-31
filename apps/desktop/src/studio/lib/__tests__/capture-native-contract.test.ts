import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CAPTURE_HUD_COMMAND_EVENT,
  CAPTURE_HUD_STATE_EVENT,
} from "@/capture/protocol";

// `capture-native.ts` is the only place that calls the capture commands.
// This test holds its calls to the spec's names and argument shapes, and its
// event names and window labels against the Rust source (`src-tauri/src`).
// Command registration and argument names against the Rust fns are checked
// for every caller by `src/lib/__tests__/tauri-command-contract.test.ts`.

interface Call {
  command: string;
  args: unknown;
}

const calls: Call[] = [];
const listeners: string[] = [];
let active = true;

const realCore = await import("@tauri-apps/api/core");
const realEvent = await import("@tauri-apps/api/event");
// bun changes these namespaces in place, so after the mocks below
// `realCore.invoke` would be the mock itself.
const earlierInvoke = realCore.invoke;
const earlierListen = realEvent.listen;

mock.module("@tauri-apps/api/core", () => ({
  ...realCore,
  invoke: (command: string, args?: unknown, options?: unknown) => {
    if (!active) {
      return earlierInvoke(command, args as never, options as never);
    }
    calls.push({ command, args });
    return Promise.resolve(undefined);
  },
}));
mock.module("@tauri-apps/api/event", () => ({
  ...realEvent,
  listen: (event: string, handler: unknown) => {
    if (!active) {
      return earlierListen(event, handler as never);
    }
    listeners.push(event);
    return Promise.resolve(() => undefined);
  },
}));

const capture = await import("@/studio/lib/capture-native");

afterAll(() => {
  active = false;
});

beforeEach(() => {
  calls.length = 0;
  listeners.length = 0;
});

const last = (): Call => calls.at(-1) as Call;

describe("commands send the spec's names and arguments", () => {
  test("overlay and screenshots", async () => {
    const rect = { x: 1, y: 2, width: 3, height: 4 };
    await capture.screenshotBegin("screenshot", "area");
    expect(last()).toEqual({
      command: "studio_screenshot_begin",
      args: { purpose: "screenshot", mode: "area" },
    });
    await capture.overlayReady("s1");
    expect(last()).toEqual({
      command: "studio_overlay_ready",
      args: { sessionId: "s1" },
    });
    await capture.screenshotCommit("s1", rect);
    expect(last()).toEqual({
      command: "studio_screenshot_commit",
      args: { sessionId: "s1", rect },
    });
    await capture.screenshotCancel("s1");
    expect(last()).toEqual({
      command: "studio_screenshot_cancel",
      args: { sessionId: "s1" },
    });
    await capture.screenshotDisplay();
    expect(last()).toEqual({
      command: "studio_screenshot_display",
      args: undefined,
    });
    for (const [call, command] of [
      [capture.screenshotDelete, "studio_screenshot_delete"],
      [capture.screenshotReveal, "studio_screenshot_reveal"],
      [capture.screenshotCopy, "studio_screenshot_copy"],
    ] as const) {
      await call("/p/a.png");
      expect(last()).toEqual({ command, args: { path: "/p/a.png" } });
    }
    await capture.overlaySetPassthrough(true);
    expect(last()).toEqual({
      command: "studio_overlay_set_passthrough",
      args: { passthrough: true },
    });
    await capture.overlayHide();
    expect(last().command).toBe("studio_overlay_hide");
  });

  test("HUD window and settings", async () => {
    await capture.hudShow({
      anchor: "bottom-right",
      width: 400,
      height: 120,
      focus: false,
    });
    expect(last()).toEqual({
      command: "studio_hud_show",
      args: { anchor: "bottom-right", width: 400, height: 120, focus: false },
    });
    await capture.hudHide();
    expect(last().command).toBe("studio_hud_hide");
    await capture.captureSettingsGet();
    expect(last().command).toBe("studio_capture_settings_get");
    const settings = {
      shortcutsEnabled: true,
      shortcuts: {
        screenshotArea: "Alt+Shift+S",
        screenshotDisplay: "Alt+Shift+F",
        toggleToolbar: "Alt+Shift+T",
        record: "Alt+Shift+R",
        recordDisplay: "Alt+Shift+1",
        recordArea: "Alt+Shift+2",
        recordWindow: "Alt+Shift+3",
        recordLastArea: "Alt+Shift+4",
        screenshotWindow: "Alt+Shift+5",
        screenshotLastArea: "Alt+Shift+6",
        pauseRecording: "Alt+Shift+P",
        stopRecording: "Alt+Shift+R",
        cancelRecording: "Alt+Shift+X",
      },
      hideFromCapture: true,
      copyToClipboard: true,
      showPreview: true,
      saveFolder: null,
      keepInTray: true,
    };
    await capture.captureSettingsSet(settings);
    expect(last()).toEqual({
      command: "studio_capture_settings_set",
      args: { settings },
    });
    await capture.captureShortcutsPause(true);
    expect(last()).toEqual({
      command: "studio_capture_shortcuts_pause",
      args: { paused: true },
    });
  });

  test("the display to record, the last area and closing", async () => {
    const rect = { x: 1, y: 2, width: 3, height: 4 };
    await capture.overlayDisplay("s1", "d2");
    expect(last()).toEqual({
      command: "studio_overlay_display",
      args: { sessionId: "s1", displayId: "d2" },
    });
    await capture.displayPreviews();
    expect(last().command).toBe("studio_capture_display_previews");
    await capture.displayChoiceGet();
    expect(last().command).toBe("studio_capture_display_get");
    await capture.displayChoiceSet(null);
    expect(last()).toEqual({
      command: "studio_capture_display_set",
      args: { displayId: null },
    });
    await capture.areaRemember("d2", rect);
    expect(last()).toEqual({
      command: "studio_capture_area_remember",
      args: { displayId: "d2", rect },
    });
    await capture.closeQuits();
    expect(last().command).toBe("studio_close_quits");
    await capture.quitHold();
    expect(last().command).toBe("studio_quit_hold");
    await capture.quitNow();
    expect(last().command).toBe("studio_quit");
  });

  test("listeners subscribe to the spec's event names", async () => {
    await capture.onOverlaySession(() => undefined);
    await capture.onScreenshotTaken(() => undefined);
    await capture.onHudVisibility(() => undefined);
    await capture.onCaptureShortcut(() => undefined);
    await capture.onDisplayChoice(() => undefined);
    expect(listeners).toEqual([
      "capture-overlay-session",
      "capture-screenshot-taken",
      "capture-hud-visibility",
      "studio-capture-shortcut",
      "capture-display-choice",
    ]);
  });

  test("the window-to-window events are the spec's", () => {
    expect(CAPTURE_HUD_STATE_EVENT).toBe("capture-hud-state");
    expect(CAPTURE_HUD_COMMAND_EVENT).toBe("capture-hud-command");
  });
});

describe("Rust side", () => {
  const TAURI_SRC = join(import.meta.dir, "../../../../src-tauri/src");
  const STUDIO_SRC = join(TAURI_SRC, "studio");
  const rust = readdirSync(STUDIO_SRC)
    .filter((name) => name.endsWith(".rs") && !name.endsWith("_tests.rs"))
    .map((name) => readFileSync(join(STUDIO_SRC, name), "utf8"))
    .join("\n");

  test("emits the events the windows listen to", () => {
    for (const event of [
      capture.OVERLAY_SESSION_EVENT,
      capture.SCREENSHOT_TAKEN_EVENT,
      capture.HUD_VISIBILITY_EVENT,
      capture.CAPTURE_SHORTCUT_EVENT,
      capture.DISPLAY_CHOICE_EVENT,
    ]) {
      expect(rust).toContain(`"${event}"`);
    }
  });

  test("knows every shortcut key of the settings", () => {
    for (const key of capture.CAPTURE_SHORTCUT_KEYS) {
      const variant = key.charAt(0).toUpperCase() + key.slice(1);
      expect(rust).toContain(`CaptureShortcutKey::${variant}`);
    }
  });

  test("creates the windows with the labels and page the webview uses", () => {
    expect(rust).toContain(`"${capture.CAPTURE_HUD_WINDOW}"`);
    expect(rust).toContain(`"${capture.CAPTURE_OVERLAY_WINDOW}"`);
    expect(rust).toContain("capture.html#hud");
    expect(rust).toContain("capture.html#overlay");
  });
});
