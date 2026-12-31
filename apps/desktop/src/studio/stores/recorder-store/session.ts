// The running take: start with the countdown, cancel, pause, resume, stop,
// discard, restart and leaving the error phase.

import { messageOf } from "@/lib/error-message";
import type { RecordingSession } from "@/studio/lib/native";
import type { FinishRecordingOutput } from "@/studio/recorder/finish-recording";
import { transition } from "@/studio/recorder/recorder-phase";
import {
  defaultRecordingName,
  headTrimMs,
} from "@/studio/recorder/recording-math";
import {
  type RecorderContext,
  SESSION_RESET,
} from "@/studio/stores/recorder-store/context";
import {
  NO_RESTART_AFTER_RELOAD,
  tracksBeforeReload,
} from "@/studio/stores/recorder-store/restore";
import {
  lostDeviceNotice,
  missingDeviceNotice,
  type RecorderSetup,
} from "@/studio/stores/recorder-store/setup";
import type { RecorderState } from "@/studio/stores/recorder-store/types";

const COUNTDOWN_TICK_MS = 1000;

export type SessionActions = Pick<
  RecorderState,
  | "start"
  | "cancelCountdown"
  | "pause"
  | "resume"
  | "stop"
  | "discard"
  | "restart"
  | "dismissError"
>;

export interface RecorderSession {
  actions: SessionActions;
  /** Ends the take in the error phase with `message`, devices released. */
  fail: (message: string) => Promise<void>;
}

export const createRecorderSession = (
  {
    set,
    get,
    deps,
    runtime,
    move,
    nextSession,
    pauseTracks,
    follow,
  }: RecorderContext,
  { releaseDevices, reopenLostDevices }: RecorderSetup
): RecorderSession => {
  /** Stops the webview recorders and returns their outcomes. */
  const stopTracks = async () => {
    const running = runtime.tracks;
    runtime.tracks = null;
    return running ? await running.stop() : [];
  };

  const fail = async (message: string): Promise<void> => {
    nextSession();
    await stopTracks();
    releaseDevices();
    if (transition(get().phase, "fail") === null) {
      set({ error: message });
    } else {
      set({ ...SESSION_RESET, phase: "error", error: message });
    }
  };

  /** Fails with `sentence` followed by why `error` happened. */
  const failWith = (sentence: string, error: unknown): Promise<void> =>
    fail(`${sentence} ${messageOf(error)}`.trim());

  /** Runs a cleanup that a following start must wait for. */
  const settle = async <T>(cleanup: Promise<T>): Promise<T> => {
    runtime.settling = cleanup.then(() => undefined);
    return await cleanup;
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

  /** Cancels a take that has just started, with `notice` as the reason. */
  const failStart = async (notice: string, token: number): Promise<void> => {
    const cancelError = await settle(cancelTake());
    if (token !== runtime.sessionToken) {
      return;
    }
    await (cancelError === null
      ? fail(notice)
      : failWith(`${notice} Its files could not be removed.`, cancelError));
  };

  /** Counts down, and stops early when a device of `chosen` goes away. */
  const runCountdown = async (chosen: RecorderState, token: number) => {
    for (let left = chosen.countdownSeconds; left > 0; left--) {
      if (token !== runtime.sessionToken || lostDeviceNotice(chosen, get())) {
        return;
      }
      set({ countdownRemaining: left });
      await deps.sleep(COUNTDOWN_TICK_MS);
    }
    if (token === runtime.sessionToken) {
      set({ countdownRemaining: 0 });
    }
  };

  /**
   * Pause or resume in Rust, and the recorders with it. The recorders run a
   * little longer than the screen on both sides, never shorter: they pause
   * after it and resume before it. `track-sync.ts` cuts off what is too much;
   * what was never recorded could not be brought back.
   */
  const pauseOrResume = async (event: "pause" | "resume"): Promise<void> => {
    if (get().phase !== (event === "pause" ? "recording" : "paused")) {
      return;
    }
    const token = runtime.sessionToken;
    try {
      if (event === "resume") {
        pauseTracks(false);
      }
      const status = await (event === "pause"
        ? deps.pauseRecording()
        : deps.resumeRecording());
      if (token !== runtime.sessionToken) {
        return;
      }
      follow(event);
      get().applyStatus(status);
      set({ actionError: null });
    } catch (error) {
      if (token !== runtime.sessionToken) {
        return;
      }
      // The screen did not change, so the recorders stay as it is.
      pauseTracks(get().phase === "paused");
      set({ actionError: `Could not ${event}. ${messageOf(error)}` });
    }
  };

  /** The session once ffmpeg runs, or null when it failed or was cancelled. */
  const startedSession = async (
    starting: Promise<RecordingSession>,
    token: number
  ): Promise<RecordingSession | null> => {
    try {
      const session = await starting;
      // Cancelled while ffmpeg was starting: `cancelCountdown` stops it.
      return token === runtime.sessionToken ? session : null;
    } catch (error) {
      if (token === runtime.sessionToken) {
        await failWith("The recording could not start.", error);
      }
      return null;
    } finally {
      runtime.pendingSession = null;
    }
  };

  /** Starts the recorders of the open devices. */
  const startTracks = (session: RecordingSession): void => {
    const { cameraStream, microphoneStream } = get();
    runtime.tracksPaused = false;
    runtime.tracks = deps.startWebviewTracks({
      projectDir: session.projectDir,
      startedAtEpochMs: session.startedAtEpochMs,
      camera: cameraStream,
      microphone: microphoneStream,
    });
  };

  const actions: SessionActions = {
    start: async () => {
      const chosen = get();
      const { target, fps, countdownSeconds, systemAudio } = chosen;
      if (!target || transition(get().phase, "start") === null) {
        return;
      }
      const token = nextSession();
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
      await runtime.settling;
      if (token !== runtime.sessionToken) {
        return;
      }

      // ffmpeg starts NOW, with the countdown, so hardware encoders are warm
      // when it ends; the head is trimmed in the project (headTrimMs). System
      // audio is sent only when asked for.
      const sessionPromise = deps.startRecording({
        target,
        fps,
        projectName,
        ...(systemAudio ? { systemAudio: true } : {}),
      });
      runtime.pendingSession = sessionPromise;
      const countdown = runCountdown(chosen, token);

      const session = await startedSession(sessionPromise, token);
      if (!session) {
        return;
      }
      set({
        session,
        starting: false,
        // Why the take records no system audio, when it was asked for.
        systemAudioNotice: session.systemAudioError ?? null,
      });
      startTracks(session);

      await countdown;
      if (token !== runtime.sessionToken) {
        return;
      }
      const lost = lostDeviceNotice(chosen, get());
      if (lost) {
        await failStart(lost, token);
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
      const cancelNative = () => deps.cancelRecording().catch(() => undefined);
      const hadSession = get().session !== null;
      const starting = runtime.pendingSession;
      nextSession();
      move("cancelCountdown");
      set({ ...SESSION_RESET });
      await settle(
        (async () => {
          await stopTracks();
          if (hadSession || starting) {
            // Also ends a start that still waits for its first frame.
            await cancelNative();
          }
          if (hadSession || !starting) {
            return;
          }
          // The cancel may have come before Rust knew of the start.
          const started = await starting.then(
            () => true,
            () => false
          );
          if (started) {
            await cancelNative();
          }
        })()
      );
    },

    pause: () => pauseOrResume("pause"),
    resume: () => pauseOrResume("resume"),

    stop: async () => {
      const { session, projectName, countdownEndEpochMs } = get();
      if (!(session && move("stop"))) {
        return null;
      }
      const token = runtime.sessionToken;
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
      if (token !== runtime.sessionToken) {
        return null;
      }
      if (!stopped.ok) {
        await failWith("The recording could not be finished.", stopped.error);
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
          tracks: runtime.restored ? tracksBeforeReload(result) : outcomes,
        });
      } catch (error) {
        await fail(messageOf(error));
        return null;
      }
      move("finished");
      set({ ...SESSION_RESET, error: null });
      for (const listener of runtime.recordedListeners) {
        listener(output);
      }
      return output;
    },

    discard: async () => {
      if (!move("discard")) {
        return;
      }
      nextSession();
      set({ ...SESSION_RESET });
      await settle(
        (async () => {
          await stopTracks();
          // The setup may be open again already, with devices of its own.
          if (get().phase !== "setup") {
            releaseDevices();
          }
          try {
            await deps.cancelRecording();
          } catch (error) {
            releaseDevices();
            set({
              phase: "error",
              error: `The recording was stopped, but its files could not be removed. ${messageOf(error)}`,
            });
          }
        })()
      );
    },

    restart: async () => {
      if (transition(get().phase, "restart") === null) {
        return;
      }
      if (!get().target) {
        // Only a take from before a reload runs without a target.
        set({ actionError: NO_RESTART_AFTER_RELOAD });
        return;
      }
      if (!move("restart")) {
        return;
      }
      const token = nextSession();
      set({ ...SESSION_RESET, error: null });
      const cancelError = await settle(cancelTake());
      if (token !== runtime.sessionToken || get().phase !== "setup") {
        return;
      }
      if (cancelError !== null) {
        await failWith("The recording could not be restarted.", cancelError);
        return;
      }
      await reopenLostDevices();
      if (token !== runtime.sessionToken || get().phase !== "setup") {
        return;
      }
      // Never a take without a device the user chose.
      const missing = missingDeviceNotice(get());
      if (missing) {
        await fail(missing);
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
  };

  return { actions, fail };
};
