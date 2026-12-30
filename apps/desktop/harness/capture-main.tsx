// The capture windows (toolbar and overlay) in a browser tab, fed by a fake
// main window and a fake Rust side, for looking at every state without the
// app. Dev only. Run the harness server (see vite.config.ts), then open
//   /harness/capture.html?state=<state>#hud       idle (default), area, notice,
//        countdown, recording, dropping, paused, finishing, preview, preview-only
//   /harness/capture.html?mode=<purpose>-<mode>#overlay
//        screenshot-area (default), record-window, record-area
//   /harness/capture.html#settings                the Capture settings section
// Every command the windows send is listed on `window.__capture.commands`.
import { emit, listen } from "@tauri-apps/api/event";
import { createRoot } from "react-dom/client";
import type { CaptureSettings } from "../src/studio/lib/capture-native";
import {
  DISPLAY,
  DISPLAYS,
  displayChoice,
  displayPreviewList,
  drawDesktop,
  hudStateFor,
  overlaySession,
  SCREENSHOT,
  SETTINGS_REPORT,
  settingsReport,
} from "./capture-fixtures";
import { installTauriMocks } from "./tauri-mocks";
import "../src/index.css";

interface CaptureHarness {
  commands: unknown[];
  invokes: { cmd: string; args: unknown }[];
  setPhase: (phase: string) => void;
}

declare global {
  interface Window {
    __capture: CaptureHarness;
  }
}

const params = new URLSearchParams(window.location.search);
const scenario = params.get("state") ?? "idle";
const view = window.location.hash.slice(1) || "hud";
let hudState = hudStateFor(scenario);
let hudVisible = false;
let chosenDisplay: string | null = null;
let desktopUrl = "";

const harness: CaptureHarness = {
  commands: [],
  invokes: [],
  setPhase: (phase) => {
    hudState = { ...hudState, phase: phase as typeof hudState.phase };
    emit("capture-hud-state", hudState).catch(() => undefined);
  },
};
window.__capture = harness;

const setHudVisible = (visible: boolean): void => {
  if (hudVisible !== visible) {
    hudVisible = visible;
    setTimeout(() => {
      emit("capture-hud-visibility", { visible }).catch(() => undefined);
    }, 30);
  }
};

installTauriMocks((cmd, record) => {
  if (!cmd.startsWith("studio_")) {
    return Promise.resolve(undefined);
  }
  harness.invokes.push({ cmd, args: record });
  switch (cmd) {
    case "studio_hud_show":
      setHudVisible(true);
      return Promise.resolve({ value: null });
    case "studio_hud_hide":
      setHudVisible(false);
      return Promise.resolve({ value: null });
    case "studio_capture_settings_get":
      return Promise.resolve({ value: SETTINGS_REPORT });
    case "studio_capture_settings_set":
      return Promise.resolve({
        value: settingsReport(record.settings as CaptureSettings),
      });
    case "studio_list_displays":
      return Promise.resolve({ value: DISPLAYS });
    case "studio_capture_display_previews":
      return Promise.resolve({ value: displayPreviewList(desktopUrl) });
    case "studio_capture_display_get":
      return Promise.resolve({ value: displayChoice(chosenDisplay) });
    case "studio_capture_display_set":
      chosenDisplay = (record.displayId as string | null) ?? null;
      return Promise.resolve({ value: displayChoice(chosenDisplay) });
    default:
      return Promise.resolve({ value: null });
  }
});

// Tauri's event mocks know `emit` but not `emitTo`: deliver targeted events to
// this one page like a broadcast.
{
  const internals = (
    window as unknown as {
      __TAURI_INTERNALS__: {
        invoke: (cmd: string, args: unknown, options?: unknown) => unknown;
      };
    }
  ).__TAURI_INTERNALS__;
  const invoke = internals.invoke;
  internals.invoke = (cmd, args, options) => {
    if (cmd === "plugin:event|emit_to") {
      const { event, payload } = args as { event: string; payload: unknown };
      return invoke("plugin:event|emit", { event, payload }, options);
    }
    return invoke(cmd, args, options);
  };
}

const later = (ms: number, run: () => void): void => {
  setTimeout(run, ms);
};

const start = async (): Promise<void> => {
  const desktop = await drawDesktop();
  desktopUrl = desktop;
  const internals = (
    window as unknown as { __TAURI_INTERNALS__: Record<string, unknown> }
  ).__TAURI_INTERNALS__;
  // The saved screenshot's thumbnail is the drawn desktop.
  internals.convertFileSrc = (path: string) =>
    path.endsWith(".png") ? desktop : path;

  const root = document.documentElement;
  root.style.background =
    view === "settings"
      ? ""
      : `url(${desktop}) center / cover no-repeat, #1e3a5f`;

  if (view === "settings") {
    const { CaptureSettings } = await import(
      "../src/components/settings/capture-settings"
    );
    const element = document.getElementById("root");
    if (element) {
      createRoot(element).render(
        <div className="min-h-screen bg-background px-4 pt-10 pb-6 text-foreground">
          <div className="mx-auto max-w-2xl">
            <CaptureSettings />
          </div>
        </div>
      );
    }
    return;
  }

  await listen<{ type: string }>("capture-hud-command", (event) => {
    harness.commands.push(event.payload);
    if (event.payload.type === "hello") {
      emit("capture-hud-state", hudState).catch(() => undefined);
    }
  });
  await import("../src/capture/main");

  if (view === "overlay") {
    const [purpose, mode] = (params.get("mode") ?? "screenshot-area").split(
      "-"
    ) as ["screenshot" | "record", "area" | "window" | "display"];
    if (purpose === "screenshot") {
      root.style.background = "#000";
    }
    root.style.width = `${DISPLAY.width / DISPLAY.scaleFactor}px`;
    later(300, () => {
      emit("capture-overlay-session", overlaySession(purpose, mode, desktop));
    });
    return;
  }

  if (scenario === "preview-only") {
    later(300, () => {
      emit("capture-screenshot-taken", SCREENSHOT).catch(() => undefined);
    });
    return;
  }
  later(300, () => setHudVisible(true));
  if (scenario === "preview") {
    later(600, () => {
      emit("capture-screenshot-taken", SCREENSHOT).catch(() => undefined);
    });
  }
};

start();
