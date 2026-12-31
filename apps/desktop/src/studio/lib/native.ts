// The contract between the webview and the Rust side of the studio
// (`src-tauri/src/studio/*`). Every Tauri command and event of the recorder,
// the media tools and the exporter is declared here, and nowhere else calls
// `invoke` for them. Rust implements exactly these names and shapes
// (serde `rename_all = "camelCase"`).
//
// Paths are absolute unless a field says otherwise. Times are milliseconds.

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AudioTrackSource,
  CaptureInfo,
  VideoTrackSource,
} from "@/studio/types";

// ---------------------------------------------------------------------------
// ffmpeg (fetched on first use, pinned and checksum-verified by Rust)
// ---------------------------------------------------------------------------

export type FfmpegState = "missing" | "downloading" | "ready" | "unsupported";

export interface FfmpegStatus {
  state: FfmpegState;
  /** Version string of the ready binary, e.g. `7.1`. */
  version?: string;
  path?: string;
  /** "managed" was downloaded by Backstage, "custom" is a path set by the user. */
  source?: "managed" | "custom";
  /** Why the state is "unsupported" or why the last download failed. */
  message?: string;
}

export interface FfmpegProgress {
  downloadedBytes: number;
  totalBytes: number | null;
  stage: "download" | "verify" | "extract";
}

export const FFMPEG_PROGRESS_EVENT = "studio-ffmpeg-progress";

export const ffmpegStatus = (): Promise<FfmpegStatus> =>
  invoke("studio_ffmpeg_status");

/** Downloads, verifies and unpacks the pinned ffmpeg build. Resolves when ready. */
export const ffmpegInstall = (): Promise<FfmpegStatus> =>
  invoke("studio_ffmpeg_install");

/**
 * Lets the user pick an ffmpeg they already have, in a file dialog Rust
 * opens, so the page never names the program Rust runs. Null when the user
 * closed the dialog.
 */
export const ffmpegChooseCustom = (): Promise<FfmpegStatus | null> =>
  invoke("studio_ffmpeg_choose_custom");

export const onFfmpegProgress = (
  handler: (progress: FfmpegProgress) => void
): Promise<UnlistenFn> =>
  listen<FfmpegProgress>(FFMPEG_PROGRESS_EVENT, (event) =>
    handler(event.payload)
  );

// ---------------------------------------------------------------------------
// Capture sources
// ---------------------------------------------------------------------------

export interface CaptureDisplay {
  id: string;
  name: string;
  /** Position and size in physical desktop pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFactor: number;
  isPrimary: boolean;
}

export interface CaptureWindow {
  id: string;
  title: string;
  appName: string;
  x: number;
  y: number;
  width: number;
  height: number;
  displayId: string;
}

export interface CaptureCapabilities {
  /** False on a session the recorder cannot capture (e.g. Linux Wayland). */
  screen: boolean;
  window: boolean;
  region: boolean;
  systemAudio: boolean;
  /** Plain sentence for the user when `screen` is false. */
  reason?: string;
  /**
   * macOS screen recording permission: "granted", "denied" or "unknown"
   * (not asked yet). Always "granted" on Windows and Linux.
   */
  permission: "granted" | "denied" | "unknown";
}

export type CaptureTarget =
  | { kind: "display"; displayId: string }
  | {
      kind: "region";
      displayId: string;
      /** Physical pixels, relative to the display's top-left corner. */
      rect: { x: number; y: number; width: number; height: number };
    }
  | { kind: "window"; windowId: string };

export const captureCapabilities = (): Promise<CaptureCapabilities> =>
  invoke("studio_capture_capabilities");

export const listDisplays = (): Promise<CaptureDisplay[]> =>
  invoke("studio_list_displays");

export const listWindows = (): Promise<CaptureWindow[]> =>
  invoke("studio_list_windows");

/** Opens the OS settings page where the user grants screen recording (macOS). */
export const openCapturePermissionSettings = (): Promise<void> =>
  invoke("studio_open_capture_permission_settings");

// ---------------------------------------------------------------------------
// Recording session (one at a time)
// ---------------------------------------------------------------------------

export interface StartRecordingOptions {
  target: CaptureTarget;
  fps: 30 | 60;
  /** Name of the new project; Rust creates `<appData>/recordings/<id>/`. */
  projectName: string;
  /**
   * Draw the system cursor into the video instead of recording telemetry.
   * Default false: the editor draws its own smooth cursor.
   */
  bakeCursor?: boolean;
  /**
   * Record the sound the computer plays (WASAPI loopback, Windows only; see
   * `CaptureCapabilities.systemAudio`). A failure never stops the recording:
   * it comes back as `RecordingSession.systemAudioError`.
   */
  systemAudio?: boolean;
}

/** One system-wide recorder key and whether Backstage could register it. */
export interface GlobalHotkeyAvailability {
  /** As shown to the user, e.g. `Alt+Shift+P`. */
  label: string;
  /** False when another program holds the key. */
  available: boolean;
}

/**
 * The system-wide keys, registered by Rust only while a recording runs. The
 * label is "" for a key the user cleared.
 */
export interface GlobalHotkeys {
  /** Pause while recording, resume while paused. */
  pause: GlobalHotkeyAvailability;
  stop: GlobalHotkeyAvailability;
  /** Deletes the take, after a question. */
  cancel: GlobalHotkeyAvailability;
}

export interface RecordingSession {
  sessionId: string;
  projectId: string;
  /** Absolute path of the project folder. */
  projectDir: string;
  /**
   * `Date.now()`-style epoch milliseconds of the first captured frame: the
   * zero of source time. The webview subtracts it from its own camera and
   * microphone start times to get their `offsetMs`.
   */
  startedAtEpochMs: number;
  capture: CaptureInfo;
  /** True while system audio is recorded for this session. */
  systemAudio?: boolean;
  /** Why system audio is not recorded although it was asked for. */
  systemAudioError?: string;
  /** The system-wide pause, stop and cancel keys of this session. */
  hotkeys?: GlobalHotkeys;
}

export type RecordingPhase =
  | "idle"
  | "starting"
  | "recording"
  | "paused"
  | "stopping";

export interface RecordingStatus {
  phase: RecordingPhase;
  session?: RecordingSession;
  /** Recorded time so far, without paused spans. */
  elapsedMs: number;
  /** Frames ffmpeg reported as dropped; shown as a warning above a threshold. */
  droppedFrames: number;
}

/** One stretch of the screen recording between two pauses. */
export interface ScreenSegment {
  /** Epoch milliseconds of its first frame. */
  startedAtEpochMs: number;
  durationMs: number;
}

export interface RecordingResult {
  projectId: string;
  projectDir: string;
  display: VideoTrackSource;
  /** File name of the cursor telemetry inside the project folder, if recorded. */
  cursorPath?: string;
  capture: CaptureInfo;
  /**
   * The sound the computer played (`system-audio.wav` inside the project
   * folder, offset 0 against the screen track), when it was recorded.
   */
  systemAudio?: AudioTrackSource;
  /** Why system audio is missing or ended early, as a sentence. */
  systemAudioWarning?: string;
  screenSegments?: ScreenSegment[];
  /** The device files on disk, for a page that reloaded during the take. */
  webviewTracks?: RecoveredRecording["tracks"];
}

/** Emitted about twice a second while a session exists, and on every phase change. */
export const RECORDING_STATUS_EVENT = "studio-recording-status";

export const startRecording = (
  options: StartRecordingOptions
): Promise<RecordingSession> => invoke("studio_start_recording", { options });

export const pauseRecording = (): Promise<RecordingStatus> =>
  invoke("studio_pause_recording");

export const resumeRecording = (): Promise<RecordingStatus> =>
  invoke("studio_resume_recording");

/** Finalizes the files. The caller then writes `project.json`. */
export const stopRecording = (): Promise<RecordingResult> =>
  invoke("studio_stop_recording");

/** Stops and deletes the project folder of the running session. */
export const cancelRecording = (): Promise<void> =>
  invoke("studio_cancel_recording");

export const recordingStatus = (): Promise<RecordingStatus> =>
  invoke("studio_recording_status");

/** A take that an earlier run of Backstage left without a project. */
export interface RecoveredRecording {
  projectName: string;
  startedAtEpochMs: number;
  result: RecordingResult;
  /** Camera and microphone files, for `finalizeWebviewTrack`. */
  tracks: {
    kind: "camera" | "microphone";
    inputName: string;
    offsetMs: number;
  }[];
}

/** Puts lost takes together. Their projects still have to be written. */
export const recoverRecordings = (): Promise<RecoveredRecording[]> =>
  invoke("studio_recover_recordings");

/** A system-wide recorder key was pressed (only while a recording runs). */
export interface RecorderHotkeyEvent {
  key: "pause" | "stop";
}

export const RECORDER_HOTKEY_EVENT = "studio-recorder-hotkey";

/** A plain sentence: system audio stopped during the recording (device unplugged or changed). */
export const SYSTEM_AUDIO_LOST_EVENT = "studio-system-audio-lost";

export const onRecorderHotkey = (
  handler: (event: RecorderHotkeyEvent) => void
): Promise<UnlistenFn> =>
  listen<RecorderHotkeyEvent>(RECORDER_HOTKEY_EVENT, (event) =>
    handler(event.payload)
  );

export const onSystemAudioLost = (
  handler: (message: string) => void
): Promise<UnlistenFn> =>
  listen<string>(SYSTEM_AUDIO_LOST_EVENT, (event) => handler(event.payload));

export const onRecordingStatus = (
  handler: (status: RecordingStatus) => void
): Promise<UnlistenFn> =>
  listen<RecordingStatus>(RECORDING_STATUS_EVENT, (event) =>
    handler(event.payload)
  );

// ---------------------------------------------------------------------------
// Media tools
// ---------------------------------------------------------------------------

export interface MediaProbe {
  durationMs: number;
  hasVideo: boolean;
  hasAudio: boolean;
  width?: number;
  height?: number;
  fps?: number;
}

export const probeMedia = (path: string): Promise<MediaProbe> =>
  invoke("studio_probe_media", { path });

/**
 * Rewrites a MediaRecorder file (WebM without a seek index) from the project
 * folder into a seekable track: `camera` to H.264 MP4 with a short GOP,
 * `microphone` to AAC M4A. Deletes the input on success.
 */
export const finalizeWebviewTrack = (args: {
  projectDir: string;
  kind: "camera" | "microphone";
  /** File name inside the project folder. */
  inputName: string;
  offsetMs: number;
  /** The parts to keep of a paused take (`track-sync.ts`); absent keeps all. */
  pieces?: { mediaStartMs: number; mediaEndMs: number; atMs: number }[];
}): Promise<VideoTrackSource | AudioTrackSource> =>
  invoke("studio_finalize_webview_track", { args });

/**
 * Copies or transcodes any video file into a new project folder as its
 * display track (H.264, short GOP), for "import a video".
 */
export const importVideo = (args: {
  sourcePath: string;
  projectName: string;
}): Promise<RecordingResult> => invoke("studio_import_video", { args });

/** One picture of a still sequence and how long it stays on screen. */
export interface StillFrame {
  /** Absolute path of a PNG or JPEG. */
  path: string;
  durationMs: number;
}

/**
 * Makes a new project whose screen track shows `frames` one after the other
 * (H.264, 30 fps, short GOP): how an image design opens on the timeline.
 */
export const importStills = (args: {
  frames: StillFrame[];
  projectName: string;
}): Promise<RecordingResult> => invoke("studio_import_stills", { args });

/** Peaks for the timeline waveform: `buckets` values from 0 to 1. */
export const audioPeaks = (args: {
  path: string;
  buckets: number;
}): Promise<number[]> => invoke("studio_audio_peaks", { args });

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export type ExportFormat = "mp4" | "webm" | "gif";

/**
 * How the webview hands over the composed frames:
 * - "h264": an H.264 Annex B elementary stream from WebCodecs; ffmpeg only
 *   muxes it (`-c:v copy`) for MP4, and transcodes it for WebM and GIF.
 * - "mjpeg": one JPEG per frame (`-f image2pipe`), for webviews without WebCodecs.
 */
export type ExportVideoInput = "h264" | "mjpeg";

/** One kept piece of an audio file, placed on the output timeline. */
export interface AudioEditSegment {
  /** Absolute path of the audio or video file to read audio from. */
  path: string;
  /** Start inside that file. */
  mediaStartMs: number;
  mediaEndMs: number;
  /** Where the piece starts in the exported video. */
  outputStartMs: number;
  /** Playback rate of the piece; pitch is kept. */
  speed: number;
  gain: number;
  /** Fade from silence at the start, output milliseconds. Absent means none. */
  fadeInMs?: number;
  /** Fade to silence at the end, output milliseconds. Absent means none. */
  fadeOutMs?: number;
}

export interface ExportOptions {
  outputPath: string;
  format: ExportFormat;
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  videoInput: ExportVideoInput;
  /** Target video bitrate in bits per second for inputs ffmpeg has to encode. */
  videoBitrate: number;
  audio: AudioEditSegment[];
}

export interface ExportProgress {
  jobId: string;
  /** Frames ffmpeg has written. */
  frames: number;
  stage: "encoding" | "finishing" | "done" | "failed" | "cancelled";
  message?: string;
}

export const EXPORT_PROGRESS_EVENT = "studio-export-progress";

/** Starts ffmpeg and returns the job id that the write calls refer to. */
export const exportStart = (options: ExportOptions): Promise<string> =>
  invoke("studio_export_start", { options });

/**
 * Appends encoded bytes (an H.264 chunk or one JPEG) to the job's video pipe.
 * The bytes travel as a raw IPC body, not as JSON. Resolves when ffmpeg has
 * taken them, which is the back-pressure for the render loop.
 */
export const exportWrite = (jobId: string, bytes: Uint8Array): Promise<void> =>
  invoke("studio_export_write", bytes, { headers: { "x-job-id": jobId } });

/** Closes the video pipe and waits for ffmpeg to finish the file. */
export const exportFinish = (jobId: string): Promise<void> =>
  invoke("studio_export_finish", { jobId });

export const exportCancel = (jobId: string): Promise<void> =>
  invoke("studio_export_cancel", { jobId });

/** Opens the system file manager with a finished export selected. */
export const revealExport = (path: string): Promise<void> =>
  invoke("studio_reveal_export", { path });

export const onExportProgress = (
  handler: (progress: ExportProgress) => void
): Promise<UnlistenFn> =>
  listen<ExportProgress>(EXPORT_PROGRESS_EVENT, (event) =>
    handler(event.payload)
  );

// ---------------------------------------------------------------------------
// Writing webview recordings (camera, microphone) to disk in chunks
// ---------------------------------------------------------------------------

/**
 * Opens a file in the project folder for appending and returns a handle id.
 * MediaRecorder chunks are appended with `appendChunk`, so a long recording
 * never sits in memory.
 */
export const openChunkFile = (args: {
  projectDir: string;
  fileName: string;
  /** Kept on disk for a take that is lost before it is saved. */
  offsetMs?: number;
}): Promise<string> => invoke("studio_chunk_open", { args });

export const appendChunk = (
  handleId: string,
  bytes: Uint8Array
): Promise<void> =>
  invoke("studio_chunk_append", bytes, {
    headers: { "x-handle-id": handleId },
  });

export const closeChunkFile = (handleId: string): Promise<void> =>
  invoke("studio_chunk_close", { handleId });

/**
 * Copies a background image a project saved as an absolute path (2.0.9 or
 * earlier) into the project folder as `name`. Rust reads the source, so the
 * page needs no read access outside the folders it was given. A copy that is
 * already there is kept; throws when the source is gone, protected or not an
 * image.
 */
export const adoptBackgroundImageFile = (args: {
  projectDir: string;
  sourcePath: string;
  name: string;
}): Promise<void> => invoke("studio_adopt_background_image", { args });
