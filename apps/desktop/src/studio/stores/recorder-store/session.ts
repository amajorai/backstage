// The running take: start with the countdown, cancel, pause, resume, stop,
// discard, restart and leaving the error phase.

import { messageOf } from "@/lib/error-message";
import type { RecordingSession, RecordingStatus } from "@/studio/lib/native";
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
import type { RecorderSetup } from "@/studio/stores/recorder-store/setup";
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
  { set, get, deps, runtime, move, nextSession, follow }: RecorderContext,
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

  const runCountdown = async (seconds: number, token: number) => {
    for (let left = seconds; left > 0; left--) {
      if (token !== runtime.sessionToken) {
        return;
      }
      set({ countdownRemaining: left });
      await deps.sleep(COUNTDOWN_TICK_MS);
    }
    if (token === runtime.sessionToken) {
      set({ countdownRemaining: 0 });
    }
  };

  /** Pause or resume in Rust, then the recorders and the phase follow. */
  const pauseOrResume = async (
    event: "pause" | "resume",
    from: RecorderState["phase"],
    call: () => Promise<RecordingStatus>
  ): Promise<void> => {
    if (get().phase !== from) {
      return;
    }
    try {
      const status = await call();
      follow(event);
      get().applyStatus(status);
      set({ actionError: null });
    } catch (error) {
      set({ actionError: `Could not ${event}. ${messageOf(error)}` });
    }
  };

  const actions: SessionActions = {
    start: async () => {
      const { target, fps, countdownSeconds, systemAudio } = get();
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
      const countdown = runCountdown(countdownSeconds, token);

      let session: RecordingSession;
      try {
        session = await sessionPromise;
      } catch (error) {
        if (token === runtime.sessionToken) {
          await failWith("The recording could not start.", error);
        }
        return;
      } finally {
        runtime.pendingSession = null;
      }
      if (token !== runtime.sessionToken) {
        // Cancelled while ffmpeg was starting; `cancelCountdown` stops it.
        return;
      }
      set({
        session,
        starting: false,
        // Why the take records no system audio, when it was asked for.
        systemAudioNotice: session.systemAudioError ?? null,
      });
      runtime.tracks = deps.startWebviewTracks({
        projectDir: session.projectDir,
        startedAtEpochMs: session.startedAtEpochMs,
        camera: get().cameraStream,
        microphone: get().microphoneStream,
      });

      await countdown;
      if (token !== runtime.sessionToken) {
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
      const starting = runtime.pendingSession;
      nextSession();
      move("cancelCountdown");
      set({ ...SESSION_RESET });
      await settle(
        (async () => {
          await stopTracks();
          // ffmpeg still starting is cancelled once it is up. A start that
          // failed needs no cancel.
          const started =
            hadSession ||
            (starting !== null &&
              (await starting.then(
                () => true,
                () => false
              )));
          if (started) {
            await deps.cancelRecording().catch(() => undefined);
          }
        })()
      );
    },

    pause: () => pauseOrResume("pause", "recording", deps.pauseRecording),
    resume: () => pauseOrResume("resume", "paused", deps.resumeRecording),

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
          tracks: outcomes,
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
          releaseDevices();
          try {
            await deps.cancelRecording();
          } catch (error) {
            set({
              phase: "error",
              error: `The recording was stopped, but its files could not be removed. ${messageOf(error)}`,
            });
          }
        })()
      );
    },

    restart: async () => {
      if (!(get().target && move("restart"))) {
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
      if (token !== runtime.sessionToken) {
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
