// The running session's actions: start with the countdown, cancel, pause,
// resume, stop, discard, restart and leaving the error phase.

import { messageOf } from "@/lib/error-message";
import type { RecordingSession } from "@/studio/lib/native";
import type { FinishRecordingOutput } from "@/studio/recorder/finish-recording";
import { transition } from "@/studio/recorder/recorder-phase";
import {
  defaultRecordingName,
  headTrimMs,
} from "@/studio/recorder/recording-math";
import type { RecorderContext } from "@/studio/stores/recorder-store/context";
import type { DeviceControl } from "@/studio/stores/recorder-store/devices";
import {
  SESSION_RESET,
  startOptions,
  systemAudioNoticeOf,
} from "@/studio/stores/recorder-store/helpers";
import type { SessionControl } from "@/studio/stores/recorder-store/session-control";
import type { RecorderState } from "@/studio/stores/recorder-store/types";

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

export const createSessionActions = (
  { set, get, deps, runtime, move }: RecorderContext,
  { releaseDevices, reopenLostDevices }: DeviceControl,
  { stopTracks, cancelTake, fail, notifyRecorded, runCountdown }: SessionControl
): SessionActions => ({
  start: async () => {
    const { target, fps, countdownSeconds, systemAudio } = get();
    if (!target || transition(get().phase, "start") === null) {
      return;
    }
    runtime.sessionToken += 1;
    const token = runtime.sessionToken;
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
    // when it ends; the head is trimmed in the project (headTrimMs).
    const sessionPromise = deps.startRecording(
      startOptions(target, fps, projectName, systemAudio)
    );
    runtime.pendingSession = sessionPromise;
    const countdown = runCountdown(countdownSeconds, token);

    let session: RecordingSession;
    try {
      session = await sessionPromise;
    } catch (error) {
      if (token === runtime.sessionToken) {
        await fail(`The recording could not start. ${messageOf(error)}`.trim());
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
      systemAudioNotice: systemAudioNoticeOf(session),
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
    runtime.sessionToken += 1;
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
    runtime.settling = cleanup;
    await cleanup;
  },

  pause: async () => {
    if (get().phase !== "recording") {
      return;
    }
    try {
      const status = await deps.pauseRecording();
      runtime.tracks?.pause();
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
      runtime.tracks?.resume();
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
    runtime.sessionToken += 1;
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
    runtime.settling = cleanup;
    await cleanup;
  },

  restart: async () => {
    if (!(get().target && move("restart"))) {
      return;
    }
    runtime.sessionToken += 1;
    const token = runtime.sessionToken;
    set({ ...SESSION_RESET, error: null });
    const cleanup = cancelTake();
    runtime.settling = cleanup.then(() => undefined);
    const cancelError = await cleanup;
    if (token !== runtime.sessionToken || get().phase !== "setup") {
      return;
    }
    if (cancelError !== null) {
      await fail(
        `The recording could not be restarted. ${messageOf(cancelError)}`.trim()
      );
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
});
