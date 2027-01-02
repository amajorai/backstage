// Answers for the app's own Rust commands. The demo has no Rust side, so
// status questions get a calm "not here" answer and anything that needs the
// computer (recording, video export, local models) says so in plain words.

import {
  CAPTURE_SHORTCUT_KEYS,
  type CaptureSettings,
  type CaptureSettingsReport,
} from "@/studio/lib/capture-native";
import { readFile, urlFor } from "./vfs";

type Row = Record<string, unknown>;

/** Thrown for work only the desktop app can do; the app shows the message. */
export class DesktopOnlyError extends Error {
  constructor(what: string) {
    super(
      `${what} needs the desktop app, which is a free download. This is the browser demo.`
    );
    this.name = "DesktopOnlyError";
  }
}

const secrets = new Map<string, string>();

// `agent_policy_get` and `agent_policy_set`: what agents may do without
// asking. The demo keeps the choice for the visit, with the same defaults and
// the same rule as the desktop app: a capture is never allowed unasked.
type PolicyMode = "allow" | "ask" | "deny";
const POLICY_CLASSES = ["read", "write", "destructive", "capture"] as const;
const POLICY_CALLERS = ["external", "inApp"] as const;
const POLICY_MODES: readonly string[] = ["allow", "ask", "deny"];
const agentPolicy: Record<
  (typeof POLICY_CALLERS)[number],
  Record<(typeof POLICY_CLASSES)[number], PolicyMode>
> = {
  external: {
    read: "allow",
    write: "allow",
    destructive: "ask",
    capture: "ask",
  },
  inApp: {
    read: "allow",
    write: "allow",
    destructive: "allow",
    capture: "ask",
  },
};

const setAgentPolicy = (wanted: unknown): void => {
  if (!wanted || typeof wanted !== "object") {
    return;
  }
  const patch = wanted as Record<string, Record<string, unknown> | undefined>;
  for (const caller of POLICY_CALLERS) {
    for (const policyClass of POLICY_CLASSES) {
      const mode = patch[caller]?.[policyClass];
      if (typeof mode === "string" && POLICY_MODES.includes(mode)) {
        agentPolicy[caller][policyClass] =
          policyClass === "capture" && mode === "allow"
            ? "ask"
            : (mode as PolicyMode);
      }
    }
  }
};

// `studio_capture_settings_get` and `_set`: the capture shortcuts and
// screenshot options. The demo keeps them for the visit, with the same
// defaults as the desktop app, and every shortcut reads as free. The types are
// the app's own, so a shortcut that is missing here fails the type check.
const CAPTURE_DEFAULTS: CaptureSettings = {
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
let captureSettings = structuredClone(CAPTURE_DEFAULTS);

const captureAvailability = (): CaptureSettingsReport["availability"] =>
  Object.fromEntries(
    CAPTURE_SHORTCUT_KEYS.map((key) => {
      const label = captureSettings.shortcuts[key];
      return [key, { label, available: label !== "", error: null }];
    })
  ) as CaptureSettingsReport["availability"];

const captureReport = (): CaptureSettingsReport => ({
  settings: structuredClone(captureSettings),
  defaults: structuredClone(CAPTURE_DEFAULTS),
  availability: captureAvailability(),
  defaultFolder: "C:\\Users\\you\\Pictures\\Backstage",
  windowCapture: true,
  tray: true,
});

const setCaptureSettings = (wanted: unknown): void => {
  if (wanted && typeof wanted === "object") {
    captureSettings = {
      ...captureSettings,
      ...(wanted as Partial<CaptureSettings>),
    };
  }
};

const displays = [
  {
    id: "display-1",
    name: "Built-in display",
    x: 0,
    y: 0,
    width: 2560,
    height: 1600,
    scaleFactor: 2,
    isPrimary: true,
  },
];

// `studio_audio_peaks`, played by the browser's own decoder: the loudest
// sample of each bucket, 0 to 1, like the Rust command returns.
const audioPeaks = async (path: string, buckets: number): Promise<number[]> => {
  const bytes = await readFile(path);
  const context = new OfflineAudioContext(1, 1, 48_000);
  const audio = await context.decodeAudioData(
    bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    ) as ArrayBuffer
  );
  const samples = audio.getChannelData(0);
  const size = Math.max(1, Math.floor(samples.length / buckets));
  const peaks: number[] = [];
  for (let bucket = 0; bucket < buckets; bucket++) {
    let peak = 0;
    const end = Math.min(samples.length, (bucket + 1) * size);
    for (let index = bucket * size; index < end; index++) {
      peak = Math.max(peak, Math.abs(samples[index] ?? 0));
    }
    peaks.push(Math.min(1, peak));
  }
  return peaks;
};

const fetchAsBase64 = async (url: string): Promise<string> => {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not load ${url}`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
};

const DESKTOP_ONLY: Record<string, string> = {
  acp_prompt: "Talking to a coding agent",
  download_embedding_models: "Smart search",
  download_upscaler: "Upscaling",
  embed_image: "Smart search",
  embed_text: "Smart search",
  export_backup: "Saving a backup",
  import_backup: "Restoring a backup",
  studio_export_start: "Exporting a video",
  studio_ffmpeg_install: "Installing ffmpeg",
  studio_import_video: "Importing a video",
  studio_screenshot_begin: "Taking a screenshot",
  studio_start_recording: "Recording your screen",
  upscale_image: "Upscaling",
  youtube_oauth_initiate: "Connecting YouTube",
};

/** Answers one app command. Unknown ones get null, like a quiet backend. */
export const appCommand = async (
  cmd: string,
  record: Row
): Promise<unknown> => {
  const desktopOnly = DESKTOP_ONLY[cmd];
  if (desktopOnly) {
    throw new DesktopOnlyError(desktopOnly);
  }
  switch (cmd) {
    case "migrate_app_data":
    case "is_bria_available":
    case "local_embeddings_available":
      return false;
    // The demo never updates itself: no install kind, nothing to install
    // on quit.
    case "update_install_info":
      return { kind: "other", silent: false };
    case "mark_update_quit":
    case "set_update_installing":
      return null;
    case "secure_storage_exists":
      return secrets.has(String(record.key));
    case "secure_storage_retrieve":
      return secrets.get(String(record.key)) ?? null;
    case "secure_storage_store":
      secrets.set(String(record.key), String(record.value));
      return null;
    case "secure_storage_remove_encrypted":
      secrets.delete(String(record.key));
      return null;
    case "get_embedded_project_ids":
    case "get_failed_embedding_ids":
    case "search_similar_embeddings":
    case "agent_permission_pending":
    case "studio_list_windows":
      return [];
    case "agent_policy_set":
      setAgentPolicy(record.policy);
      return { schemaVersion: 1, ...structuredClone(agentPolicy) };
    case "agent_policy_get":
      return { schemaVersion: 1, ...structuredClone(agentPolicy) };
    case "get_embedding_stats":
      return { embedded: 0, failed: 0 };
    case "embedding_model_status":
      return { downloaded: false, loaded: false };
    case "upscaler_status":
      return { downloaded: false };
    // No Google sign-in in the browser: the demo is signed out, with no
    // OAuth client saved, so My Channel shows its connect card and nothing
    // else.
    case "youtube_oauth_status":
      return {
        signed_in: false,
        channel_id: null,
        channel_name: null,
        channel_thumbnail: null,
        client_saved: false,
        client_id: null,
      };
    case "mcp_bridge_status":
    case "mcp_bridge_set_enabled":
      // The demo has no bridge to start, so it reads as stopped.
      return {
        state: "stopped",
        port: 37_842,
        error: null,
        tokenPersisted: true,
      };
    case "studio_ffmpeg_status":
      return {
        state: "ready",
        version: "7.1",
        source: "managed",
        path: "/bin/ffmpeg",
      };
    case "studio_capture_capabilities":
      return {
        screen: true,
        window: true,
        region: true,
        systemAudio: true,
        permission: "granted",
      };
    case "studio_list_displays":
      return displays;
    case "studio_capture_settings_set":
      setCaptureSettings(record.settings);
      return captureReport();
    case "studio_capture_settings_get":
      return captureReport();
    case "studio_recover_recordings":
      return [];
    case "studio_recording_status":
      return { phase: "idle", elapsedMs: 0, droppedFrames: 0 };
    case "studio_audio_peaks": {
      const args = record.args as { path: string; buckets: number };
      return await audioPeaks(args.path, args.buckets);
    }
    case "fetch_as_base64":
      return await fetchAsBase64(String(record.url));
    case "agent_read_image_file":
      return urlFor(String(record.path));
    default:
      if (cmd.startsWith("studio_")) {
        throw new DesktopOnlyError("This");
      }
      return null;
  }
};
