// Example data for the capture harness page (capture.html): a drawn desktop
// with a few windows, recorder snapshots for every toolbar state, a
// screenshot result and the capture settings. Dev only.
import type { CaptureHudState } from "../src/capture/protocol";
import {
  CAPTURE_SHORTCUT_KEYS,
  type CaptureSettings,
  type CaptureSettingsReport,
  type CaptureShortcutKey,
  type DisplayChoice,
  type DisplayPreview,
  type OverlaySession,
  type ScreenshotResult,
  type ShortcutAvailability,
} from "../src/studio/lib/capture-native";
import type { CaptureDisplay, CaptureWindow } from "../src/studio/lib/native";

/** The display the overlay covers: 1920 x 1080 CSS px at 125 %. */
export const DISPLAY: CaptureDisplay = {
  id: "display-1",
  name: "DELL U2723QE",
  x: 0,
  y: 0,
  width: 2400,
  height: 1350,
  scaleFactor: 1.25,
  isPrimary: true,
};

const SECOND_DISPLAY: CaptureDisplay = {
  id: "display-2",
  name: "LG HDR 4K",
  x: 2400,
  y: 0,
  width: 3840,
  height: 2160,
  scaleFactor: 2,
  isPrimary: false,
};

export const DISPLAYS: CaptureDisplay[] = [DISPLAY, SECOND_DISPLAY];

/** The answer of Rust when the display `chosen` is remembered. */
export const displayChoice = (chosen: string | null): DisplayChoice => ({
  chosen,
  unplugged: false,
  current: chosen ?? DISPLAY.id,
});

/** The picker's displays: a picture of the first, none of the second. */
export const displayPreviewList = (picture: string): DisplayPreview[] =>
  DISPLAYS.map(({ id, name, width, height, isPrimary }) => ({
    id,
    name,
    width,
    height,
    isPrimary,
    dataUrl: isPrimary ? picture : null,
  }));

/** Top-most first, physical px, like Rust lists them. */
export const WINDOWS: CaptureWindow[] = [
  {
    id: "w-chat",
    title: "Team chat",
    appName: "Slack",
    x: 1500,
    y: 160,
    width: 700,
    height: 860,
    displayId: DISPLAY.id,
  },
  {
    id: "w-editor",
    title: "main.rs - backstage",
    appName: "Visual Studio Code",
    x: 120,
    y: 90,
    width: 1500,
    height: 1000,
    displayId: DISPLAY.id,
  },
  {
    id: "w-browser",
    title: "Backstage docs",
    appName: "Microsoft Edge",
    x: 700,
    y: 420,
    width: 1500,
    height: 820,
    displayId: DISPLAY.id,
  },
];

const WINDOW_COLORS: Record<string, [string, string]> = {
  "w-chat": ["#3f0e40", "#f8f8f8"],
  "w-editor": ["#1f1f1f", "#252526"],
  "w-browser": ["#e8eaed", "#ffffff"],
};

/** Paints the fake desktop at physical size and returns it as a PNG URL. */
export const drawDesktop = async (): Promise<string> => {
  const canvas = document.createElement("canvas");
  canvas.width = DISPLAY.width;
  canvas.height = DISPLAY.height;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("No 2D canvas");
  }
  const wallpaper = context.createLinearGradient(
    0,
    0,
    canvas.width,
    canvas.height
  );
  wallpaper.addColorStop(0, "#1e3a5f");
  wallpaper.addColorStop(0.55, "#3b6e8f");
  wallpaper.addColorStop(1, "#c98b5a");
  context.fillStyle = wallpaper;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "rgb(0 0 0 / 0.35)";
  context.fillRect(0, canvas.height - 60, canvas.width, 60);
  // Bottom-most first, so the top-most window is painted last.
  for (const win of [...WINDOWS].reverse()) {
    const [bar, body] = WINDOW_COLORS[win.id] ?? ["#333", "#444"];
    context.fillStyle = "rgb(0 0 0 / 0.35)";
    context.fillRect(win.x + 8, win.y + 12, win.width, win.height);
    context.fillStyle = body;
    context.fillRect(win.x, win.y, win.width, win.height);
    context.fillStyle = bar;
    context.fillRect(win.x, win.y, win.width, 48);
    context.fillStyle = win.id === "w-browser" ? "#202124" : "#f0f0f0";
    context.font = "26px Segoe UI, sans-serif";
    context.fillText(`${win.appName}  ${win.title}`, win.x + 20, win.y + 33);
    context.fillStyle = win.id === "w-editor" ? "#3c3c3c" : "#d0d4da";
    for (let line = 0; line < Math.floor((win.height - 90) / 38); line++) {
      const width = ((line * 137) % 9) * 60 + 200;
      context.fillRect(
        win.x + 40,
        win.y + 80 + line * 38,
        Math.min(width, win.width - 80),
        16
      );
    }
  }
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png")
  );
  if (!blob) {
    throw new Error("No PNG");
  }
  return URL.createObjectURL(blob);
};

export const overlaySession = (
  purpose: OverlaySession["purpose"],
  mode: OverlaySession["mode"],
  frameUrl: string | null
): OverlaySession => ({
  sessionId: `session-${purpose}-${mode}`,
  purpose,
  mode,
  display: DISPLAY,
  frameUrl: purpose === "screenshot" ? frameUrl : null,
  windows: WINDOWS,
  displays: DISPLAYS,
  startRect: null,
  grabMs: 31,
});

const IDLE: CaptureHudState = {
  phase: "setup",
  mode: "display",
  target: { kind: "display", displayId: DISPLAY.id },
  fps: 60,
  countdownRemaining: 0,
  cameras: [
    { deviceId: "cam-1", label: "Logitech BRIO" },
    { deviceId: "cam-2", label: "OBS Virtual Camera" },
  ],
  microphones: [
    { deviceId: "mic-1", label: "Shure MV7" },
    { deviceId: "mic-2", label: "Microphone Array (Realtek)" },
  ],
  cameraDeviceId: null,
  microphoneDeviceId: "mic-1",
  systemAudio: true,
  systemAudioSupported: true,
  elapsed: { statusElapsedMs: 0, receivedAtMs: 0, running: false, headMs: 0 },
  droppingFrames: false,
  actionError: null,
  notice: null,
  hotkeys: {
    pause: "Alt+Shift+P",
    stop: "Alt+Shift+R",
    cancel: "Alt+Shift+X",
    record: "Alt+Shift+R",
    toggleToolbar: "Alt+Shift+T",
    screenshotArea: "Alt+Shift+S",
    screenshotDisplay: "Alt+Shift+F",
    screenshotWindow: "Alt+Shift+5",
  },
  displays: DISPLAYS,
  displayChoice: displayChoice(null),
  askDiscard: false,
  showPreview: true,
  toolbarRequest: 1,
};

/** One recorder snapshot per toolbar state, by the `state` URL switch. */
export const hudStateFor = (name: string): CaptureHudState => {
  const live = (patch: Partial<CaptureHudState>): CaptureHudState => ({
    ...IDLE,
    elapsed: {
      statusElapsedMs: 83_400,
      receivedAtMs: Date.now(),
      running: patch.phase === "recording",
      headMs: 0,
    },
    ...patch,
  });
  switch (name) {
    case "area":
      return { ...IDLE, mode: "area", cameraDeviceId: "cam-1" };
    case "notice":
      return {
        ...IDLE,
        phase: "error",
        notice:
          "The recording could not start. ffmpeg exited before the first frame.",
      };
    case "countdown":
      return { ...IDLE, phase: "countdown", countdownRemaining: 3 };
    case "recording":
    case "confirm":
      return live({ phase: "recording" });
    case "dropping":
      return live({ phase: "recording", droppingFrames: true });
    case "paused":
      return live({ phase: "paused" });
    case "finishing":
      return live({ phase: "finishing" });
    default:
      return IDLE;
  }
};

export const SCREENSHOT: ScreenshotResult = {
  id: "shot-1",
  path: "C:\\Users\\me\\Pictures\\Backstage\\Backstage Screenshot 2026-12-02 at 14.05.33.png",
  width: 1280,
  height: 720,
  copied: true,
  copyError: null,
  timings: {
    grabMs: 18,
    cropMs: 2,
    encodeMs: 41,
    copyMs: 12,
    saveMs: 9,
    totalMs: 63,
  },
};

const SETTINGS: CaptureSettings = {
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

/** Another program holds this one, so its row shows the message. */
const TAKEN = "Ctrl+Shift+F";

const availabilityOf = (
  shortcuts: CaptureSettings["shortcuts"]
): CaptureSettingsReport["availability"] =>
  Object.fromEntries(
    CAPTURE_SHORTCUT_KEYS.map((key): [string, ShortcutAvailability] => {
      const label = shortcuts[key];
      const taken = label === TAKEN;
      return [
        key,
        {
          label,
          available: label !== "" && !taken,
          error: taken
            ? `${TAKEN} is used by another program. Pick another shortcut.`
            : null,
        },
      ];
    })
  ) as Record<CaptureShortcutKey, ShortcutAvailability>;

/** What Rust reports after it saved `settings`. */
export const settingsReport = (
  settings: CaptureSettings
): CaptureSettingsReport => ({
  settings,
  defaults: SETTINGS,
  availability: availabilityOf(settings.shortcuts),
  defaultFolder: "C:\\Users\\me\\Pictures\\Backstage",
  windowCapture: true,
  tray: true,
});

export const SETTINGS_REPORT: CaptureSettingsReport = settingsReport({
  ...SETTINGS,
  shortcuts: { ...SETTINGS.shortcuts, screenshotDisplay: TAKEN },
});
