// The recorder store's state, actions and native dependencies.

import type {
  CaptureTarget,
  cancelRecording,
  onRecordingStatus,
  onSystemAudioLost,
  pauseRecording,
  RecordingSession,
  RecordingStatus,
  recordingStatus,
  resumeRecording,
  startRecording,
  stopRecording,
} from "@/studio/lib/native";
import type {
  FinishRecordingOutput,
  finishRecording,
} from "@/studio/recorder/finish-recording";
import type { RecorderPhase } from "@/studio/recorder/recorder-phase";
import type { DroppedFramesState } from "@/studio/recorder/recording-math";
import type { startWebviewTracks } from "@/studio/recorder/use-webview-tracks";

export type RecorderFps = 30 | 60;
export type CountdownSeconds = 0 | 3 | 5;

/** The native status, with why the screen capture ended on its own. */
export type RecorderStatus = RecordingStatus & {
  /** A sentence for the user while the take waits paused for that reason. */
  captureLost?: string;
};

export interface RecorderState {
  phase: RecorderPhase;
  target: CaptureTarget | null;
  fps: RecorderFps;
  /** null is "No camera", `SYSTEM_DEFAULT_DEVICE` the system default. */
  cameraDeviceId: string | null;
  /** null is "No microphone", `SYSTEM_DEFAULT_DEVICE` the system default. */
  microphoneDeviceId: string | null;
  countdownSeconds: CountdownSeconds;
  /**
   * Record the sound the computer plays. The dialog offers it only where
   * Rust reports the capability (Windows).
   */
  systemAudio: boolean;
  /** Seconds left on the countdown; 0 when not counting. */
  countdownRemaining: number;
  /** True between Start and the first frame (ffmpeg is starting). */
  starting: boolean;

  /** Open device streams, for the dialog's preview and meters and the recording. */
  cameraStream: MediaStream | null;
  microphoneStream: MediaStream | null;
  /** True while a device is being opened. */
  cameraPending: boolean;
  microphonePending: boolean;
  /** Why a device could not be opened, as a sentence. */
  cameraError: string | null;
  microphoneError: string | null;

  session: RecordingSession | null;
  /** Name given to the project of the running session. */
  projectName: string | null;
  /** Epoch ms the countdown ended; the head before it is trimmed. */
  countdownEndEpochMs: number | null;
  /** Last native status and the local time it arrived. */
  status: RecorderStatus | null;
  statusReceivedAtMs: number;
  dropped: DroppedFramesState;

  /** The last error as a plain sentence (phase "error"). */
  error: string | null;
  /** A pause or resume that failed; the session goes on. */
  actionError: string | null;
  /**
   * Why system audio is not (or no longer) recorded in the running session,
   * or what a reload of the page ended, as a sentence. The recording goes on
   * without it.
   */
  systemAudioNotice: string | null;

  // Setup
  /** The record dialog opened: phase "setup", devices open. */
  openSetup: () => void;
  /** The record dialog closed without recording: devices released. */
  closeSetup: () => void;
  setTarget: (target: CaptureTarget | null) => void;
  setFps: (fps: RecorderFps) => void;
  setCountdownSeconds: (seconds: CountdownSeconds) => void;
  setCameraDeviceId: (deviceId: string | null) => void;
  setMicrophoneDeviceId: (deviceId: string | null) => void;
  setSystemAudio: (on: boolean) => void;
  /** Opens the chosen devices again that failed or went away in the setup. */
  retryDevices: () => void;

  // Session
  /** Starts ffmpeg and the countdown. Resolves when recording or failed. */
  start: () => Promise<void>;
  /** Cancels during the countdown and goes back to setup. */
  cancelCountdown: () => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  /** Stops, writes the project and returns it (null on failure). */
  stop: () => Promise<FinishRecordingOutput | null>;
  /** Throws the running recording away (Rust deletes its folder). */
  discard: () => Promise<void>;
  /**
   * Throws the running take away and starts again with the same source,
   * devices, frame rate and countdown (the devices stay open).
   */
  restart: () => Promise<void>;
  /** Leaves the error phase. */
  dismissError: () => void;

  /** Native status from `onRecordingStatus` (exposed for tests). */
  applyStatus: (status: RecorderStatus) => void;
  /** System audio stopped mid-recording (`onSystemAudioLost`; exposed for tests). */
  applySystemAudioLost: (message: string) => void;
  /** Calls `listener` with every finished recording. Returns the unsubscribe. */
  onRecorded: (listener: (output: FinishRecordingOutput) => void) => () => void;
  /**
   * Subscribes to the native status once and brings a take back that still
   * runs after a reload of the page. Safe to call many times.
   */
  connect: () => Promise<void>;
  /** Unsubscribes from the native status and releases the devices. */
  teardown: () => void;
}

export interface RecorderDeps {
  startRecording: typeof startRecording;
  pauseRecording: typeof pauseRecording;
  resumeRecording: typeof resumeRecording;
  stopRecording: typeof stopRecording;
  cancelRecording: typeof cancelRecording;
  recordingStatus: typeof recordingStatus;
  onRecordingStatus: typeof onRecordingStatus;
  onSystemAudioLost: typeof onSystemAudioLost;
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  startWebviewTracks: typeof startWebviewTracks;
  finishRecording: (
    input: Parameters<typeof finishRecording>[0]
  ) => Promise<FinishRecordingOutput>;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}
