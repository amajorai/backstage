// The contract between the webview and the Rust side of the capture toolbar
// ("HUD"), the selection overlay, screenshots and the capture shortcuts
// (`src-tauri/src/studio/{screenshot,capture_windows,capture_shortcuts}.rs`).
// Every Tauri command and event of these features is declared here, and
// nowhere else calls `invoke` for them. Rust implements exactly these names
// and shapes (serde `rename_all = "camelCase"`).
//
// Coordinates are physical desktop pixels unless a field says otherwise.
// Times are milliseconds.

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { CaptureDisplay, CaptureWindow } from "@/studio/lib/native";
import type { Rect } from "@/studio/recorder/recording-math";

// The rectangle type of the recorder's region maths, shared, not copied.
export type { Rect } from "@/studio/recorder/recording-math";

/** Window labels Rust gives the two capture windows. */
export const CAPTURE_HUD_WINDOW = "capture-hud";
export const CAPTURE_OVERLAY_WINDOW = "capture-overlay";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type OverlayPurpose = "screenshot" | "record";
export type OverlayMode = "area" | "window" | "display";

/** One run of the selection overlay, from `studio_screenshot_begin` to commit or cancel. */
export interface OverlaySession {
  /** Random uuid. */
  sessionId: string;
  purpose: OverlayPurpose;
  mode: OverlayMode;
  /** The display under the cursor; the overlay covers exactly this display. */
  display: CaptureDisplay;
  /** Screenshot only: URL of the frozen frame (BMP) on the `bscap` protocol. */
  frameUrl: string | null;
  /** Top-most first, desktop physical px; Backstage's own windows excluded. */
  windows: CaptureWindow[];
  grabMs: number;
}

export interface ScreenshotTimings {
  grabMs: number;
  cropMs: number;
  encodeMs: number;
  copyMs: number;
  saveMs: number;
  totalMs: number;
}

export interface ScreenshotResult {
  id: string;
  /** Absolute path of the saved PNG. */
  path: string;
  width: number;
  height: number;
  copied: boolean;
  /** Why the image is not on the clipboard, as a sentence. */
  copyError: string | null;
  timings: ScreenshotTimings;
}

export type CaptureShortcutKey =
  | "screenshotArea"
  | "screenshotDisplay"
  | "toggleToolbar"
  | "record";

/** Every capture shortcut, in the order the settings list them. */
export const CAPTURE_SHORTCUT_KEYS: readonly CaptureShortcutKey[] = [
  "screenshotArea",
  "screenshotDisplay",
  "toggleToolbar",
  "record",
];

export interface CaptureSettings {
  shortcutsEnabled: boolean;
  /** Plugin syntax such as `Alt+Shift+S`; "" is unbound. */
  shortcuts: Record<CaptureShortcutKey, string>;
  /** Content protection on the HUD and the overlay (default true). */
  hideFromCapture: boolean;
  /** Default true. */
  copyToClipboard: boolean;
  /** Default true. */
  showPreview: boolean;
  /** null is the default folder. */
  saveFolder: string | null;
}

export interface ShortcutAvailability {
  label: string;
  available: boolean;
  /** Why the shortcut is not registered, as a sentence. */
  error: string | null;
}

export interface CaptureSettingsReport {
  settings: CaptureSettings;
  defaults: CaptureSettings;
  availability: Record<CaptureShortcutKey, ShortcutAvailability>;
  defaultFolder: string;
}

export type HudAnchor = "bottom-center" | "bottom-right";

export interface HudShowOptions {
  anchor: HudAnchor;
  /** Logical pixels. */
  width: number;
  height: number;
  focus: boolean;
}

export interface HudVisibility {
  visible: boolean;
}

export interface CaptureShortcutPress {
  action: "record";
}

// ---------------------------------------------------------------------------
// Screenshots and the selection overlay
// ---------------------------------------------------------------------------

/**
 * Opens the overlay on the display under the cursor. For a screenshot the
 * display is grabbed into memory first. The overlay receives the session as
 * `capture-overlay-session` and is shown once it calls `overlayReady`.
 */
export const screenshotBegin = (
  purpose: OverlayPurpose,
  mode: OverlayMode
): Promise<OverlaySession> =>
  invoke("studio_screenshot_begin", { purpose, mode });

/** The overlay rendered the session (frame decoded); Rust shows and focuses it. */
export const overlayReady = (sessionId: string): Promise<void> =>
  invoke("studio_overlay_ready", { sessionId });

/**
 * Hides the overlay first, then crops the frozen frame to `rect` (physical
 * px relative to the display's top-left), copies and saves it.
 */
export const screenshotCommit = (
  sessionId: string,
  rect: Rect
): Promise<ScreenshotResult> =>
  invoke("studio_screenshot_commit", { sessionId, rect });

/** Hides the overlay and drops the frozen frame. */
export const screenshotCancel = (sessionId: string): Promise<void> =>
  invoke("studio_screenshot_cancel", { sessionId });

/** The whole display under the cursor, at once, without the overlay. */
export const screenshotDisplay = (): Promise<ScreenshotResult> =>
  invoke("studio_screenshot_display");

/** Deletes a screenshot Backstage saved (Rust refuses any other file). */
export const screenshotDelete = (path: string): Promise<void> =>
  invoke("studio_screenshot_delete", { path });

/** Shows a saved screenshot in the system file manager. */
export const screenshotReveal = (path: string): Promise<void> =>
  invoke("studio_screenshot_reveal", { path });

/** Puts a saved screenshot on the clipboard again. */
export const screenshotCopy = (path: string): Promise<void> =>
  invoke("studio_screenshot_copy", { path });

/** Click-through on or off, for the outline of a running area recording. */
export const overlaySetPassthrough = (passthrough: boolean): Promise<void> =>
  invoke("studio_overlay_set_passthrough", { passthrough });

export const overlayHide = (): Promise<void> => invoke("studio_overlay_hide");

// ---------------------------------------------------------------------------
// Capture toolbar window
// ---------------------------------------------------------------------------

/**
 * Sizes the HUD and places it on the display under the cursor, then shows
 * it. A HUD the user moved keeps its place and is only resized.
 */
export const hudShow = ({
  anchor,
  width,
  height,
  focus,
}: HudShowOptions): Promise<void> =>
  invoke("studio_hud_show", { anchor, width, height, focus });

export const hudHide = (): Promise<void> => invoke("studio_hud_hide");

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export const captureSettingsGet = (): Promise<CaptureSettingsReport> =>
  invoke("studio_capture_settings_get");

/** Saves, registers the shortcuts again and reports what each one did. */
export const captureSettingsSet = (
  settings: CaptureSettings
): Promise<CaptureSettingsReport> =>
  invoke("studio_capture_settings_set", { settings });

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

/** Rust to the overlay: the session to show. */
export const OVERLAY_SESSION_EVENT = "capture-overlay-session";
/** Rust to every window: a screenshot was saved. */
export const SCREENSHOT_TAKEN_EVENT = "capture-screenshot-taken";
/** Rust to every window: the HUD was shown or hidden. */
export const HUD_VISIBILITY_EVENT = "capture-hud-visibility";
/** Rust to the main window: a capture shortcut that the recorder handles. */
export const CAPTURE_SHORTCUT_EVENT = "studio-capture-shortcut";

export const onOverlaySession = (
  handler: (session: OverlaySession) => void
): Promise<UnlistenFn> =>
  listen<OverlaySession>(OVERLAY_SESSION_EVENT, (event) =>
    handler(event.payload)
  );

export const onScreenshotTaken = (
  handler: (result: ScreenshotResult) => void
): Promise<UnlistenFn> =>
  listen<ScreenshotResult>(SCREENSHOT_TAKEN_EVENT, (event) =>
    handler(event.payload)
  );

export const onHudVisibility = (
  handler: (visibility: HudVisibility) => void
): Promise<UnlistenFn> =>
  listen<HudVisibility>(HUD_VISIBILITY_EVENT, (event) =>
    handler(event.payload)
  );

export const onCaptureShortcut = (
  handler: (press: CaptureShortcutPress) => void
): Promise<UnlistenFn> =>
  listen<CaptureShortcutPress>(CAPTURE_SHORTCUT_EVENT, (event) =>
    handler(event.payload)
  );
