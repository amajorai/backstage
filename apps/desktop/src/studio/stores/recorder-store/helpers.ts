// Pure helpers and constants of the recorder store.

import type {
  CaptureTarget,
  RecordingSession,
  StartRecordingOptions,
} from "@/studio/lib/native";
import { INITIAL_DROPPED_FRAMES } from "@/studio/recorder/recording-math";
import type { WebviewTrackKind } from "@/studio/recorder/use-webview-tracks";
import type {
  CountdownSeconds,
  RecorderFps,
} from "@/studio/stores/recorder-store/types";

export const COUNTDOWN_CHOICES: readonly CountdownSeconds[] = [0, 3, 5];
export const COUNTDOWN_TICK_MS = 1000;

export const messageOf = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === "string" ? error : String(error);
};

/** Stops every track of a stream (camera light and microphone indicator go off). */
export const stopStream = (stream: MediaStream | null): void => {
  if (!stream) {
    return;
  }
  for (const track of stream.getTracks()) {
    track.stop();
  }
};

/** Device id that means "the system's default device". */
export const SYSTEM_DEFAULT_DEVICE = "";

export const deviceConstraints = (
  kind: WebviewTrackKind,
  deviceId: string
): MediaStreamConstraints => {
  const device =
    deviceId === SYSTEM_DEFAULT_DEVICE ? {} : { deviceId: { exact: deviceId } };
  return kind === "camera"
    ? {
        audio: false,
        video: {
          ...device,
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 30 },
        },
      }
    : {
        video: false,
        audio: { ...device, echoCancellation: true, noiseSuppression: true },
      };
};

/** The options of `startRecording`; system audio is sent only when asked for. */
export const startOptions = (
  target: CaptureTarget,
  fps: RecorderFps,
  projectName: string,
  systemAudio: boolean
): StartRecordingOptions =>
  systemAudio
    ? { target, fps, projectName, systemAudio: true }
    : { target, fps, projectName };

/** Why the new session records no system audio, when it was asked for. */
export const systemAudioNoticeOf = (session: RecordingSession): string | null =>
  session.systemAudioError ?? null;

export const SESSION_RESET = {
  session: null,
  projectName: null,
  countdownEndEpochMs: null,
  countdownRemaining: 0,
  starting: false,
  status: null,
  statusReceivedAtMs: 0,
  dropped: INITIAL_DROPPED_FRAMES,
  actionError: null,
  systemAudioNotice: null,
} as const;
