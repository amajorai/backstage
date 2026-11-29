// The screen recorder session. One global store is right here: the app has at
// most one recording session at a time (Rust enforces it too).
//
// The store owns:
// - the setup choices (target, fps, devices, countdown),
// - the camera and microphone MediaStreams. They are opened when the record
//   dialog opens (`openSetup`) or a device choice changes, handed over to the
//   recording without reopening, and stopped on close, cancel, stop, discard
//   and every error path (`releaseDevices`). Nothing else keeps a reference,
//   so no camera or microphone stays open by accident,
// - the webview track recorders of the running session,
// - the live `RecordingStatus` from Rust (`connect` subscribes once).
//
// Phases and their legal moves are in `recorder/recorder-phase.ts`. Every
// native call goes through `RecorderDeps`, so the tests drive the whole flow
// with fakes (`__tests__/recorder-store.test.ts`).

import { createStore, type StoreApi, useStore } from "zustand";
import {
  type CaptureTarget,
  cancelRecording,
  onRecordingStatus,
  onSystemAudioLost,
  pauseRecording,
  type RecordingSession,
  type RecordingStatus,
  resumeRecording,
  type StartRecordingOptions,
  startRecording,
  stopRecording,
} from "@/studio/lib/native";
import {
  type FinishRecordingOutput,
  finishRecording,
} from "@/studio/recorder/finish-recording";
import {
  eventFromNativePhase,
  type RecorderEvent,
  type RecorderPhase,
  transition,
} from "@/studio/recorder/recorder-phase";
import {
  type DroppedFramesState,
  defaultRecordingName,
  deviceErrorMessage,
  headTrimMs,
  INITIAL_DROPPED_FRAMES,
  trackDroppedFrames,
} from "@/studio/recorder/recording-math";
import {
  startWebviewTracks,
  type WebviewTrackKind,
  type WebviewTracks,
} from "@/studio/recorder/use-webview-tracks";

export type RecorderFps = 30 | 60;
export type CountdownSeconds = 0 | 3 | 5;

export const COUNTDOWN_CHOICES: readonly CountdownSeconds[] = [0, 3, 5];
const COUNTDOWN_TICK_MS = 1000;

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
  status: RecordingStatus | null;
  statusReceivedAtMs: number;
  dropped: DroppedFramesState;

  /** The last error as a plain sentence (phase "error"). */
  error: string | null;
  /** A pause or resume that failed; the session goes on. */
  actionError: string | null;
  /**
   * Why system audio is not (or no longer) recorded in the running session,
   * as a sentence. The recording goes on without it.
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
  applyStatus: (status: RecordingStatus) => void;
  /** System audio stopped mid-recording (`onSystemAudioLost`; exposed for tests). */
  applySystemAudioLost: (message: string) => void;
  /** Calls `listener` with every finished recording. Returns the unsubscribe. */
  onRecorded: (listener: (output: FinishRecordingOutput) => void) => () => void;
  /** Subscribes to the native status once. Safe to call many times. */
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

export const defaultRecorderDeps: RecorderDeps = {
  startRecording,
  pauseRecording,
  resumeRecording,
  stopRecording,
  cancelRecording,
  onRecordingStatus,
  onSystemAudioLost,
  getUserMedia: (constraints) =>
    navigator.mediaDevices.getUserMedia(constraints),
  startWebviewTracks: (options) => startWebviewTracks(options),
  finishRecording: (input) => finishRecording(input),
  now: () => Date.now(),
  sleep: (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    }),
};

const messageOf = (error: unknown): string => {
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

const deviceConstraints = (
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
const startOptions = (
  target: CaptureTarget,
  fps: RecorderFps,
  projectName: string,
  systemAudio: boolean
): StartRecordingOptions =>
  systemAudio
    ? { target, fps, projectName, systemAudio: true }
    : { target, fps, projectName };

/** Why the new session records no system audio, when it was asked for. */
const systemAudioNoticeOf = (session: RecordingSession): string | null =>
  session.systemAudioError ?? null;

const SESSION_RESET = {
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

export const createRecorderStore = (
  deps: RecorderDeps = defaultRecorderDeps
): StoreApi<RecorderState> => {
  /** Bumped on every new session and on cancel; stale async steps check it. */
  let sessionToken = 0;
  let tracks: WebviewTracks | null = null;
  /** A cancel or discard still cleaning up; a new start waits for it. */
  let settling: Promise<void> = Promise.resolve();
  /** `startRecording` call that has not answered yet. */
  let pendingSession: Promise<RecordingSession> | null = null;
  const deviceTokens: Record<WebviewTrackKind, number> = {
    camera: 0,
    microphone: 0,
  };
  const recordedListeners = new Set<(output: FinishRecordingOutput) => void>();
  let unlisten: (() => void) | null = null;
  let unlistenSystemAudio: (() => void) | null = null;
  let connecting: Promise<void> | null = null;

  return createStore<RecorderState>()((set, get) => {
    /** Applies an event when it is legal now. Returns whether it was. */
    const move = (event: RecorderEvent): boolean => {
      const next = transition(get().phase, event);
      if (next === null) {
        return false;
      }
      set({ phase: next });
      return true;
    };

    const streamKey = (kind: WebviewTrackKind) =>
      kind === "camera" ? "cameraStream" : "microphoneStream";

    const releaseDevice = (kind: WebviewTrackKind): void => {
      deviceTokens[kind] += 1;
      stopStream(get()[streamKey(kind)]);
      if (kind === "camera") {
        set({ cameraStream: null, cameraPending: false });
      } else {
        set({ microphoneStream: null, microphonePending: false });
      }
    };

    const releaseDevices = (): void => {
      releaseDevice("camera");
      releaseDevice("microphone");
    };

    /** Devices may be open only while the dialog is up or a session runs. */
    const devicesWanted = (): boolean => get().phase === "setup";

    const setDeviceState = (
      kind: WebviewTrackKind,
      patch: {
        stream?: MediaStream | null;
        pending?: boolean;
        error?: string | null;
      }
    ): void => {
      if (kind === "camera") {
        set({
          ...(patch.stream === undefined ? {} : { cameraStream: patch.stream }),
          ...(patch.pending === undefined
            ? {}
            : { cameraPending: patch.pending }),
          ...(patch.error === undefined ? {} : { cameraError: patch.error }),
        });
      } else {
        set({
          ...(patch.stream === undefined
            ? {}
            : { microphoneStream: patch.stream }),
          ...(patch.pending === undefined
            ? {}
            : { microphonePending: patch.pending }),
          ...(patch.error === undefined
            ? {}
            : { microphoneError: patch.error }),
        });
      }
    };

    const acquireDevice = async (kind: WebviewTrackKind): Promise<void> => {
      releaseDevice(kind);
      const token = deviceTokens[kind];
      const deviceId =
        kind === "camera" ? get().cameraDeviceId : get().microphoneDeviceId;
      setDeviceState(kind, { error: null });
      if (deviceId === null || !devicesWanted()) {
        return;
      }
      setDeviceState(kind, { pending: true });
      let stream: MediaStream;
      try {
        stream = await deps.getUserMedia(deviceConstraints(kind, deviceId));
      } catch (error) {
        if (token === deviceTokens[kind]) {
          setDeviceState(kind, {
            pending: false,
            error: deviceErrorMessage(kind, error),
          });
        }
        return;
      }
      // The choice changed or the dialog closed while the device opened.
      if (token !== deviceTokens[kind] || !devicesWanted()) {
        stopStream(stream);
        return;
      }
      for (const track of stream.getTracks()) {
        track.addEventListener("ended", () => {
          if (get()[streamKey(kind)] === stream && get().phase === "setup") {
            releaseDevice(kind);
            setDeviceState(kind, {
              error: `The ${kind} was disconnected.`,
            });
          }
        });
      }
      setDeviceState(kind, { stream, pending: false });
    };

    /** A device that went away during the take is opened again. */
    const reopenLostDevices = async (): Promise<void> => {
      const reopen: Promise<void>[] = [];
      if (get().cameraDeviceId !== null && !get().cameraStream) {
        reopen.push(acquireDevice("camera"));
      }
      if (get().microphoneDeviceId !== null && !get().microphoneStream) {
        reopen.push(acquireDevice("microphone"));
      }
      await Promise.all(reopen);
    };

    /**
     * Stops the recorders and cancels the Rust session for a restart. The
     * camera and microphone streams are kept for the next take. Resolves the
     * cancel error, or null.
     */
    const cancelTake = async (): Promise<unknown> => {
      await stopTracks();
      try {
        await deps.cancelRecording();
        return null;
      } catch (error) {
        return error ?? new Error("Unknown error");
      }
    };

    /** Stops the webview recorders and returns their outcomes. */
    const stopTracks = async () => {
      const running = tracks;
      tracks = null;
      return running ? await running.stop() : [];
    };

    const fail = async (message: string): Promise<void> => {
      sessionToken += 1;
      await stopTracks();
      releaseDevices();
      if (transition(get().phase, "fail") !== null) {
        set({ ...SESSION_RESET, phase: "error", error: message });
      } else {
        set({ error: message });
      }
    };

    const notifyRecorded = (output: FinishRecordingOutput): void => {
      for (const listener of recordedListeners) {
        listener(output);
      }
    };

    const runCountdown = async (
      seconds: number,
      token: number
    ): Promise<void> => {
      for (let left = seconds; left > 0; left--) {
        if (token !== sessionToken) {
          return;
        }
        set({ countdownRemaining: left });
        await deps.sleep(COUNTDOWN_TICK_MS);
      }
      if (token === sessionToken) {
        set({ countdownRemaining: 0 });
      }
    };

    return {
      phase: "idle",
      target: null,
      fps: 60,
      cameraDeviceId: null,
      microphoneDeviceId: null,
      countdownSeconds: 3,
      systemAudio: false,
      cameraStream: null,
      microphoneStream: null,
      cameraPending: false,
      microphonePending: false,
      cameraError: null,
      microphoneError: null,
      error: null,
      ...SESSION_RESET,

      openSetup: () => {
        if (!move("open")) {
          return;
        }
        set({ error: null });
        acquireDevice("camera").catch(() => undefined);
        acquireDevice("microphone").catch(() => undefined);
      },
      closeSetup: () => {
        if (get().phase === "countdown") {
          return;
        }
        if (move("close")) {
          releaseDevices();
          set({ error: null, cameraError: null, microphoneError: null });
        }
      },
      setTarget: (target) => set({ target }),
      setFps: (fps) => set({ fps }),
      setCountdownSeconds: (countdownSeconds) => set({ countdownSeconds }),
      setCameraDeviceId: (cameraDeviceId) => {
        if (cameraDeviceId === get().cameraDeviceId) {
          return;
        }
        set({ cameraDeviceId });
        acquireDevice("camera").catch(() => undefined);
      },
      setMicrophoneDeviceId: (microphoneDeviceId) => {
        if (microphoneDeviceId === get().microphoneDeviceId) {
          return;
        }
        set({ microphoneDeviceId });
        acquireDevice("microphone").catch(() => undefined);
      },
      setSystemAudio: (systemAudio) => set({ systemAudio }),

      start: async () => {
        const { target, fps, countdownSeconds, systemAudio } = get();
        if (!target || transition(get().phase, "start") === null) {
          return;
        }
        sessionToken += 1;
        const token = sessionToken;
        const projectName = defaultRecordingName(new Date(deps.now()));
        set({
          ...SESSION_RESET,
          phase: "countdown",
          projectName,
          starting: true,
          countdownRemaining: countdownSeconds,
          error: null,
        });
        // A cancelled session may still be shutting down in Rust.
        await settling;
        if (token !== sessionToken) {
          return;
        }

        // ffmpeg starts NOW, with the countdown, so hardware encoders are warm
        // when it ends; the head is trimmed in the project (headTrimMs).
        const sessionPromise = deps.startRecording(
          startOptions(target, fps, projectName, systemAudio)
        );
        pendingSession = sessionPromise;
        const countdown = runCountdown(countdownSeconds, token);

        let session: RecordingSession;
        try {
          session = await sessionPromise;
        } catch (error) {
          if (token === sessionToken) {
            await fail(
              `The recording could not start. ${messageOf(error)}`.trim()
            );
          }
          return;
        } finally {
          pendingSession = null;
        }
        if (token !== sessionToken) {
          // Cancelled while ffmpeg was starting; `cancelCountdown` stops it.
          return;
        }
        set({
          session,
          starting: false,
          systemAudioNotice: systemAudioNoticeOf(session),
        });
        tracks = deps.startWebviewTracks({
          projectDir: session.projectDir,
          startedAtEpochMs: session.startedAtEpochMs,
          camera: get().cameraStream,
          microphone: get().microphoneStream,
        });

        await countdown;
        if (token !== sessionToken) {
          return;
        }
        set({
          countdownRemaining: 0,
          countdownEndEpochMs: countdownSeconds > 0 ? deps.now() : null,
        });
        move("began");
      },

      cancelCountdown: async () => {
        if (get().phase !== "countdown") {
          return;
        }
        const hadSession = get().session !== null;
        const starting = pendingSession;
        sessionToken += 1;
        move("cancelCountdown");
        set({ ...SESSION_RESET });
        const cleanup = (async () => {
          await stopTracks();
          if (hadSession) {
            await deps.cancelRecording().catch(() => undefined);
          } else if (starting) {
            // ffmpeg is still starting: cancel it once it is up. A start that
            // failed needs no cancel.
            const started = await starting.then(
              () => true,
              () => false
            );
            if (started) {
              await deps.cancelRecording().catch(() => undefined);
            }
          }
        })();
        settling = cleanup;
        await cleanup;
      },

      pause: async () => {
        if (get().phase !== "recording") {
          return;
        }
        try {
          const status = await deps.pauseRecording();
          tracks?.pause();
          move("pause");
          get().applyStatus(status);
          set({ actionError: null });
        } catch (error) {
          set({ actionError: `Could not pause. ${messageOf(error)}` });
        }
      },

      resume: async () => {
        if (get().phase !== "paused") {
          return;
        }
        try {
          const status = await deps.resumeRecording();
          tracks?.resume();
          move("resume");
          get().applyStatus(status);
          set({ actionError: null });
        } catch (error) {
          set({ actionError: `Could not resume. ${messageOf(error)}` });
        }
      },

      stop: async () => {
        const { session, projectName, countdownEndEpochMs } = get();
        if (!(session && move("stop"))) {
          return null;
        }
        const token = sessionToken;
        const [stopped, outcomes] = await Promise.all([
          deps.stopRecording().then(
            (result) => ({ ok: true as const, result }),
            (error: unknown) => ({ ok: false as const, error })
          ),
          stopTracks(),
        ]);
        // The recorders are done: the camera light goes off now, not after
        // the remux.
        releaseDevices();
        if (token !== sessionToken) {
          return null;
        }
        if (!stopped.ok) {
          await fail(
            `The recording could not be finished. ${messageOf(stopped.error)}`.trim()
          );
          return null;
        }
        const { result } = stopped;
        let output: FinishRecordingOutput;
        try {
          output = await deps.finishRecording({
            result,
            projectName: projectName ?? defaultRecordingName(new Date()),
            headMs: headTrimMs(
              countdownEndEpochMs,
              session.startedAtEpochMs,
              result.display.durationMs
            ),
            tracks: outcomes,
          });
        } catch (error) {
          await fail(messageOf(error));
          return null;
        }
        move("finished");
        set({ ...SESSION_RESET, error: null });
        notifyRecorded(output);
        return output;
      },

      discard: async () => {
        if (!move("discard")) {
          return;
        }
        sessionToken += 1;
        set({ ...SESSION_RESET });
        const cleanup = (async () => {
          await stopTracks();
          releaseDevices();
          try {
            await deps.cancelRecording();
          } catch (error) {
            set({
              phase: "error",
              error: `The recording was stopped, but its files could not be removed. ${messageOf(error)}`,
            });
          }
        })();
        settling = cleanup;
        await cleanup;
      },

      restart: async () => {
        if (!(get().target && move("restart"))) {
          return;
        }
        sessionToken += 1;
        const token = sessionToken;
        set({ ...SESSION_RESET, error: null });
        const cleanup = cancelTake();
        settling = cleanup.then(() => undefined);
        const cancelError = await cleanup;
        if (token !== sessionToken || get().phase !== "setup") {
          return;
        }
        if (cancelError !== null) {
          await fail(
            `The recording could not be restarted. ${messageOf(cancelError)}`.trim()
          );
          return;
        }
        await reopenLostDevices();
        if (token !== sessionToken) {
          return;
        }
        await get().start();
      },

      dismissError: () => {
        if (get().phase === "error") {
          move("close");
          set({ error: null });
        }
      },

      applyStatus: (status) => {
        const now = deps.now();
        set({
          status,
          statusReceivedAtMs: now,
          dropped: trackDroppedFrames(get().dropped, status.droppedFrames, now),
        });
        const event = eventFromNativePhase(get().phase, status.phase);
        if (event === "pause") {
          tracks?.pause();
          move("pause");
        } else if (event === "resume") {
          tracks?.resume();
          move("resume");
        } else if (event === "fail") {
          fail(
            "The recording stopped unexpectedly. The screen capture ended on its own, for example because the display was disconnected."
          ).catch(() => undefined);
        }
      },

      applySystemAudioLost: (message) => {
        // Only a running take can lose its system audio; a late event after
        // stop or discard finds no session and is ignored.
        if (get().session) {
          set({ systemAudioNotice: message });
        }
      },

      onRecorded: (listener) => {
        recordedListeners.add(listener);
        return () => {
          recordedListeners.delete(listener);
        };
      },

      connect: async () => {
        if (unlisten || connecting) {
          return await (connecting ?? Promise.resolve());
        }
        connecting = (async () => {
          try {
            const stopListening = await deps.onRecordingStatus((status) =>
              get().applyStatus(status)
            );
            unlisten = stopListening;
            unlistenSystemAudio = await deps.onSystemAudioLost((message) =>
              get().applySystemAudioLost(message)
            );
          } catch {
            // Outside Tauri (tests, browser preview) there is no event bus.
          } finally {
            connecting = null;
          }
        })();
        await connecting;
      },

      teardown: () => {
        unlisten?.();
        unlisten = null;
        unlistenSystemAudio?.();
        unlistenSystemAudio = null;
        if (get().phase === "setup" || get().phase === "idle") {
          releaseDevices();
        }
      },
    };
  });
};

/** The app's one recorder. */
export const recorderStore = createRecorderStore();

/**
 * Subscribes to a slice of the recorder state. Return stored values or
 * primitives from the selector, not new objects.
 */
export const useRecorder = <T>(selector: (state: RecorderState) => T): T =>
  useStore(recorderStore, selector);
