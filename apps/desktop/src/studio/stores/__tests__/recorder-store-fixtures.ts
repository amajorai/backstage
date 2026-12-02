// Shared fakes and fixtures of the recorder store tests.

import type {
  RecordingResult,
  RecordingSession,
  RecordingStatus,
  StartRecordingOptions,
} from "@/studio/lib/native";
import type {
  FinishRecordingInput,
  FinishRecordingOutput,
} from "@/studio/recorder/finish-recording";
import type { WebviewTracks } from "@/studio/recorder/use-webview-tracks";
import { createRecorderStore } from "@/studio/stores/recorder-store";
import type {
  RecorderDeps,
  RecorderFps,
} from "@/studio/stores/recorder-store/types";

export interface FakeTrack {
  stopped: boolean;
  stop: () => void;
  addEventListener: (type: string, listener: () => void) => void;
  end: () => void;
}

export const fakeStream = (): { stream: MediaStream; tracks: FakeTrack[] } => {
  const listeners: (() => void)[] = [];
  const track: FakeTrack = {
    stopped: false,
    stop: () => {
      track.stopped = true;
    },
    addEventListener: (_type, listener) => {
      listeners.push(listener);
    },
    end: () => {
      for (const listener of listeners) {
        listener();
      }
    },
  };
  const stream = { getTracks: () => [track] } as unknown as MediaStream;
  return { stream, tracks: [track] };
};

export const deferred = <T>() => {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

export const SESSION: RecordingSession = {
  sessionId: "s1",
  projectId: "p1",
  projectDir: "C:/rec/p1",
  startedAtEpochMs: 10_000,
  capture: {
    mode: "screen",
    rect: { x: 0, y: 0, width: 1920, height: 1080 },
    scaleFactor: 1,
  },
};

export const RESULT: RecordingResult = {
  projectId: "p1",
  projectDir: "C:/rec/p1",
  display: {
    path: "display.mp4",
    width: 1920,
    height: 1080,
    fps: 60,
    durationMs: 30_000,
    offsetMs: 0,
  },
  capture: SESSION.capture,
};

export const status = (
  phase: RecordingStatus["phase"],
  droppedFrames = 0
): RecordingStatus => ({
  phase,
  elapsedMs: 1000,
  droppedFrames,
});

/** Choices for `startTake`; unset ones keep the store default. */
interface TakeOptions {
  camera?: string;
  fps?: RecorderFps;
  systemAudio?: boolean;
  session?: RecordingSession;
}

export const setup = (overrides: Partial<RecorderDeps> = {}) => {
  const log: string[] = [];
  const opened: { stream: MediaStream; tracks: FakeTrack[] }[] = [];
  let clock = 10_000;
  const startCalls: StartRecordingOptions[] = [];
  const finishInputs: FinishRecordingInput[] = [];
  let statusHandler: ((s: RecordingStatus) => void) | null = null;
  let systemAudioLostHandler: ((message: string) => void) | null = null;
  let session = deferred<RecordingSession>();
  const trackEvents: string[] = [];

  const deps: RecorderDeps = {
    startRecording: (options) => {
      startCalls.push(options);
      log.push("startRecording");
      return session.promise;
    },
    pauseRecording: async () => {
      log.push("pauseRecording");
      return status("paused");
    },
    resumeRecording: async () => {
      log.push("resumeRecording");
      return status("recording");
    },
    stopRecording: async () => {
      log.push("stopRecording");
      return RESULT;
    },
    cancelRecording: async () => {
      log.push("cancelRecording");
    },
    onRecordingStatus: async (handler) => {
      statusHandler = handler;
      return () => {
        statusHandler = null;
      };
    },
    onSystemAudioLost: (handler) => {
      systemAudioLostHandler = handler;
      return Promise.resolve(() => {
        systemAudioLostHandler = null;
      });
    },
    getUserMedia: async (constraints) => {
      const opened_ = fakeStream();
      opened.push(opened_);
      log.push(constraints.video ? "gum:camera" : "gum:microphone");
      return opened_.stream;
    },
    startWebviewTracks: (options) => {
      log.push(
        `tracks:${options.camera ? "cam" : "-"}:${options.microphone ? "mic" : "-"}`
      );
      const tracks: WebviewTracks = {
        kinds: [],
        pause: () => trackEvents.push("pause"),
        resume: () => trackEvents.push("resume"),
        stop: async () => {
          trackEvents.push("stop");
          return [
            {
              kind: "camera",
              ok: true,
              inputName: "camera-raw.webm",
              offsetMs: 40,
            },
          ];
        },
      };
      return tracks;
    },
    finishRecording: async (input): Promise<FinishRecordingOutput> => {
      finishInputs.push(input);
      return {
        projectId: input.result.projectId,
        projectDir: input.result.projectDir,
        project: {} as FinishRecordingOutput["project"],
        warnings: [],
      };
    },
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    ...overrides,
  };
  const store = createRecorderStore(deps);
  const state = () => store.getState();
  return {
    state,
    /** Opens the dialog and starts a take with no countdown; resolves when recording. */
    startTake: async (options: TakeOptions = {}) => {
      state().openSetup();
      if (options.camera) {
        state().setCameraDeviceId(options.camera);
        await flush();
      }
      state().setTarget(TARGET);
      if (options.fps) {
        state().setFps(options.fps);
      }
      state().setCountdownSeconds(0);
      if (options.systemAudio !== undefined) {
        state().setSystemAudio(options.systemAudio);
      }
      const started = state().start();
      session.resolve(options.session ?? SESSION);
      await started;
    },
    log,
    opened,
    startCalls,
    finishInputs,
    trackEvents,
    emit: (s: RecordingStatus) => statusHandler?.(s),
    hasListener: () => statusHandler !== null,
    loseSystemAudio: (message: string) => systemAudioLostHandler?.(message),
    hasSystemAudioListener: () => systemAudioLostHandler !== null,
    resolveSession: (value: RecordingSession = SESSION) =>
      session.resolve(value),
    rejectSession: (error: unknown) => session.reject(error),
    resetSession: () => {
      session = deferred<RecordingSession>();
    },
    setClock: (ms: number) => {
      clock = ms;
    },
  };
};

export const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
};

export const TARGET = { kind: "display", displayId: "d1" } as const;
