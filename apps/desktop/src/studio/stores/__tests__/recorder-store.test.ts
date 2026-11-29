import { describe, expect, test } from "bun:test";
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
import {
  createRecorderStore,
  type RecorderDeps,
} from "@/studio/stores/recorder-store";

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

interface FakeTrack {
  stopped: boolean;
  stop: () => void;
  addEventListener: (type: string, listener: () => void) => void;
  end: () => void;
}

const fakeStream = (): { stream: MediaStream; tracks: FakeTrack[] } => {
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

const deferred = <T>() => {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const SESSION: RecordingSession = {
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

const RESULT: RecordingResult = {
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

const status = (
  phase: RecordingStatus["phase"],
  droppedFrames = 0
): RecordingStatus => ({
  phase,
  elapsedMs: 1000,
  droppedFrames,
});

const setup = (overrides: Partial<RecorderDeps> = {}) => {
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
  return {
    store,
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

const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
};

const TARGET = { kind: "display", displayId: "d1" } as const;

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("recorder store: devices", () => {
  test("opens chosen devices only during setup and stops them on close", async () => {
    const t = setup();
    t.store.getState().setCameraDeviceId("cam1");
    await flush();
    expect(t.opened).toHaveLength(0);
    t.store.getState().openSetup();
    await flush();
    expect(t.store.getState().phase).toBe("setup");
    expect(t.opened).toHaveLength(1);
    expect(t.store.getState().cameraStream).toBe(t.opened[0].stream);
    t.store.getState().closeSetup();
    expect(t.store.getState().phase).toBe("idle");
    expect(t.opened[0].tracks[0].stopped).toBe(true);
    expect(t.store.getState().cameraStream).toBeNull();
  });

  test("changing a device stops the old stream; No camera opens nothing", async () => {
    const t = setup();
    t.store.getState().openSetup();
    t.store.getState().setCameraDeviceId("cam1");
    await flush();
    t.store.getState().setCameraDeviceId("cam2");
    await flush();
    expect(t.opened[0].tracks[0].stopped).toBe(true);
    expect(t.store.getState().cameraStream).toBe(t.opened[1].stream);
    t.store.getState().setCameraDeviceId(null);
    await flush();
    expect(t.opened[1].tracks[0].stopped).toBe(true);
    expect(t.store.getState().cameraStream).toBeNull();
  });

  test("a stream that arrives after the dialog closed is stopped at once", async () => {
    const pending = deferred<MediaStream>();
    const t = setup({ getUserMedia: () => pending.promise });
    t.store.getState().openSetup();
    t.store.getState().setMicrophoneDeviceId("mic1");
    t.store.getState().closeSetup();
    const late = fakeStream();
    pending.resolve(late.stream);
    await flush();
    expect(late.tracks[0].stopped).toBe(true);
    expect(t.store.getState().microphoneStream).toBeNull();
  });

  test("a refused device gives a sentence, not a crash", async () => {
    const t = setup({
      getUserMedia: async () => {
        throw Object.assign(new Error("denied"), { name: "NotAllowedError" });
      },
    });
    t.store.getState().openSetup();
    t.store.getState().setCameraDeviceId("cam1");
    await flush();
    expect(t.store.getState().cameraError).toContain("not allowed");
    expect(t.store.getState().cameraPending).toBe(false);
  });

  test("an unplugged device during setup is released and reported", async () => {
    const t = setup();
    t.store.getState().openSetup();
    t.store.getState().setCameraDeviceId("cam1");
    await flush();
    t.opened[0].tracks[0].end();
    expect(t.store.getState().cameraStream).toBeNull();
    expect(t.store.getState().cameraError).toContain("disconnected");
  });
});

describe("recorder store: session", () => {
  test("start runs ffmpeg with the countdown, then records and trims the head", async () => {
    const t = setup();
    const state = () => t.store.getState();
    state().openSetup();
    state().setCameraDeviceId("cam1");
    state().setMicrophoneDeviceId("mic1");
    await flush();
    state().setTarget(TARGET);
    state().setCountdownSeconds(3);
    state().setFps(30);

    const started = state().start();
    await flush();
    // ffmpeg is started before the countdown has ticked once.
    expect(t.startCalls).toHaveLength(1);
    expect(t.startCalls[0].target).toEqual(TARGET);
    expect(t.startCalls[0].fps).toBe(30);
    expect(state().phase).toBe("countdown");
    t.resolveSession();
    await started;

    expect(state().phase).toBe("recording");
    expect(state().session).toEqual(SESSION);
    expect(t.log).toContain("tracks:cam:mic");
    // Clock started at 10 000 and the fake sleep advanced it by 3 s.
    expect(state().countdownEndEpochMs).toBe(13_000);
    // The dialog closing now must not stop the recording devices.
    state().closeSetup();
    expect(state().phase).toBe("recording");
    expect(t.opened[0].tracks[0].stopped).toBe(false);

    const recorded: string[] = [];
    state().onRecorded((output) => recorded.push(output.projectId));
    const output = await state().stop();
    expect(output?.projectId).toBe("p1");
    expect(recorded).toEqual(["p1"]);
    expect(state().phase).toBe("idle");
    expect(t.trackEvents).toEqual(["stop"]);
    expect(t.finishInputs[0].headMs).toBe(3000);
    expect(t.finishInputs[0].tracks[0]).toMatchObject({
      kind: "camera",
      offsetMs: 40,
    });
    // Devices are released after stop.
    expect(t.opened.every((o) => o.tracks[0].stopped)).toBe(true);
    expect(state().cameraStream).toBeNull();
    expect(state().session).toBeNull();
  });

  test("no countdown trims nothing", async () => {
    const t = setup();
    t.store.getState().openSetup();
    t.store.getState().setTarget(TARGET);
    t.store.getState().setCountdownSeconds(0);
    const started = t.store.getState().start();
    t.resolveSession();
    await started;
    expect(t.store.getState().phase).toBe("recording");
    expect(t.store.getState().countdownEndEpochMs).toBeNull();
    await t.store.getState().stop();
    expect(t.finishInputs[0].headMs).toBe(0);
  });

  test("start needs a target", async () => {
    const t = setup();
    t.store.getState().openSetup();
    await t.store.getState().start();
    expect(t.startCalls).toHaveLength(0);
    expect(t.store.getState().phase).toBe("setup");
  });

  test("cancel during the countdown cancels ffmpeg once it is up and keeps setup", async () => {
    const t = setup();
    const state = () => t.store.getState();
    state().openSetup();
    state().setCameraDeviceId("cam1");
    await flush();
    state().setTarget(TARGET);
    const started = state().start();
    await flush();
    const cancelled = state().cancelCountdown();
    expect(state().phase).toBe("setup");
    t.resolveSession();
    await Promise.all([started, cancelled]);
    expect(t.log.filter((entry) => entry === "cancelRecording")).toHaveLength(
      1
    );
    expect(t.log.some((entry) => entry.startsWith("tracks:"))).toBe(false);
    expect(state().phase).toBe("setup");
    // The dialog is still open, so the preview stream stays.
    expect(t.opened[0].tracks[0].stopped).toBe(false);
  });

  test("cancel after the session exists stops the webview tracks first", async () => {
    const t = setup({ sleep: () => new Promise(() => undefined) });
    t.store.getState().openSetup();
    t.store.getState().setTarget(TARGET);
    t.store.getState().start();
    t.resolveSession();
    await flush();
    expect(t.store.getState().session).not.toBeNull();
    await t.store.getState().cancelCountdown();
    expect(t.trackEvents).toEqual(["stop"]);
    expect(t.log.at(-1)).toBe("cancelRecording");
    expect(t.store.getState().phase).toBe("setup");
  });

  test("a start that fails ends in error with a sentence and releases devices", async () => {
    const t = setup();
    t.store.getState().openSetup();
    t.store.getState().setMicrophoneDeviceId("mic1");
    await flush();
    t.store.getState().setTarget(TARGET);
    const started = t.store.getState().start();
    t.rejectSession("ffmpeg is not installed");
    await started;
    expect(t.store.getState().phase).toBe("error");
    expect(t.store.getState().error).toBe(
      "The recording could not start. ffmpeg is not installed"
    );
    expect(t.opened[0].tracks[0].stopped).toBe(true);
    t.store.getState().openSetup();
    expect(t.store.getState().phase).toBe("setup");
  });

  test("pause and resume follow the session, also when Rust changes it", async () => {
    const t = setup();
    await t.store.getState().connect();
    t.store.getState().openSetup();
    t.store.getState().setTarget(TARGET);
    t.store.getState().setCountdownSeconds(0);
    const started = t.store.getState().start();
    t.resolveSession();
    await started;
    await t.store.getState().pause();
    expect(t.store.getState().phase).toBe("paused");
    await t.store.getState().resume();
    expect(t.store.getState().phase).toBe("recording");
    t.emit(status("paused"));
    expect(t.store.getState().phase).toBe("paused");
    expect(t.trackEvents).toEqual(["pause", "resume", "pause"]);
  });

  test("discard cancels the session and releases everything", async () => {
    const t = setup();
    t.store.getState().openSetup();
    t.store.getState().setCameraDeviceId("cam1");
    await flush();
    t.store.getState().setTarget(TARGET);
    t.store.getState().setCountdownSeconds(0);
    const started = t.store.getState().start();
    t.resolveSession();
    await started;
    await t.store.getState().discard();
    expect(t.store.getState().phase).toBe("idle");
    expect(t.log.at(-1)).toBe("cancelRecording");
    expect(t.opened[0].tracks[0].stopped).toBe(true);
  });

  test("restart cancels the take and records again with the same setup and devices", async () => {
    const t = setup();
    t.store.getState().openSetup();
    t.store.getState().setCameraDeviceId("cam1");
    await flush();
    t.store.getState().setTarget(TARGET);
    t.store.getState().setFps(30);
    t.store.getState().setCountdownSeconds(0);
    const started = t.store.getState().start();
    t.resolveSession();
    await started;
    await t.store.getState().pause();
    t.resetSession();
    const restarted = t.store.getState().restart();
    await flush();
    t.resolveSession({ ...SESSION, sessionId: "s2" });
    await restarted;
    expect(t.store.getState().phase).toBe("recording");
    expect(t.store.getState().session?.sessionId).toBe("s2");
    expect(t.log.filter((entry) => entry === "cancelRecording")).toHaveLength(
      1
    );
    expect(t.startCalls).toHaveLength(2);
    expect(t.startCalls[1].target).toEqual(TARGET);
    expect(t.startCalls[1].fps).toBe(30);
    // The camera was not closed and opened again.
    expect(t.opened).toHaveLength(1);
    expect(t.opened[0].tracks[0].stopped).toBe(false);
    expect(t.store.getState().cameraStream).toBe(t.opened[0].stream);
    expect(t.trackEvents).toContain("stop");
  });

  test("restart is ignored outside a running take", async () => {
    const t = setup();
    t.store.getState().openSetup();
    t.store.getState().setTarget(TARGET);
    await t.store.getState().restart();
    expect(t.store.getState().phase).toBe("setup");
    expect(t.log).not.toContain("cancelRecording");
  });

  test("a restart whose cancel fails ends in error", async () => {
    const t = setup({
      cancelRecording: async () => {
        throw new Error("busy");
      },
    });
    t.store.getState().openSetup();
    t.store.getState().setTarget(TARGET);
    t.store.getState().setCountdownSeconds(0);
    const started = t.store.getState().start();
    t.resolveSession();
    await started;
    await t.store.getState().restart();
    expect(t.store.getState().phase).toBe("error");
    expect(t.store.getState().error).toContain("could not be restarted");
    expect(t.startCalls).toHaveLength(1);
  });

  test("a session that dies in Rust becomes an error and stops the devices", async () => {
    const t = setup();
    await t.store.getState().connect();
    await t.store.getState().connect();
    expect(t.hasListener()).toBe(true);
    t.store.getState().openSetup();
    t.store.getState().setCameraDeviceId("cam1");
    await flush();
    t.store.getState().setTarget(TARGET);
    t.store.getState().setCountdownSeconds(0);
    const started = t.store.getState().start();
    t.resolveSession();
    await started;
    t.emit(status("idle"));
    await flush();
    expect(t.store.getState().phase).toBe("error");
    expect(t.store.getState().error).toContain("stopped unexpectedly");
    expect(t.opened[0].tracks[0].stopped).toBe(true);
    t.store.getState().teardown();
    expect(t.hasListener()).toBe(false);
  });

  test("a failing project write ends in error", async () => {
    const t = setup({
      finishRecording: async () => {
        throw new Error("The recording is on disk in C:/rec/p1, but ...");
      },
    });
    t.store.getState().openSetup();
    t.store.getState().setTarget(TARGET);
    t.store.getState().setCountdownSeconds(0);
    const started = t.store.getState().start();
    t.resolveSession();
    await started;
    expect(await t.store.getState().stop()).toBeNull();
    expect(t.store.getState().phase).toBe("error");
    expect(t.store.getState().error).toContain("C:/rec/p1");
  });

  test("a double stop writes one project", async () => {
    const t = setup();
    t.store.getState().openSetup();
    t.store.getState().setTarget(TARGET);
    t.store.getState().setCountdownSeconds(0);
    const started = t.store.getState().start();
    t.resolveSession();
    await started;
    const [a, b] = await Promise.all([
      t.store.getState().stop(),
      t.store.getState().stop(),
    ]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(t.finishInputs).toHaveLength(1);
  });

  test("dropped frames are tracked from the status", () => {
    const t = setup();
    t.setClock(50_000);
    t.store.getState().applyStatus(status("recording", 3));
    expect(t.store.getState().dropped).toEqual({
      count: 3,
      lastIncreaseAtMs: 50_000,
    });
    expect(t.store.getState().statusReceivedAtMs).toBe(50_000);
  });
});

describe("recorder store: system audio", () => {
  const startTake = async (
    t: ReturnType<typeof setup>,
    systemAudio: boolean,
    session: RecordingSession = SESSION
  ) => {
    t.store.getState().openSetup();
    t.store.getState().setTarget(TARGET);
    t.store.getState().setCountdownSeconds(0);
    t.store.getState().setSystemAudio(systemAudio);
    const started = t.store.getState().start();
    t.resolveSession(session);
    await started;
  };

  test("is off by default and not sent to Rust when off", async () => {
    const t = setup();
    expect(t.store.getState().systemAudio).toBe(false);
    await startTake(t, false);
    expect(t.startCalls[0]).not.toHaveProperty("systemAudio");
    expect(t.store.getState().systemAudioNotice).toBeNull();
  });

  test("the switch asks Rust for system audio", async () => {
    const t = setup();
    await startTake(t, true, { ...SESSION, systemAudio: true });
    expect(t.startCalls[0].systemAudio).toBe(true);
    expect(t.store.getState().phase).toBe("recording");
    expect(t.store.getState().systemAudioNotice).toBeNull();
  });

  test("a system audio start failure is a notice, and the take records", async () => {
    const t = setup();
    await startTake(t, true, {
      ...SESSION,
      systemAudio: false,
      systemAudioError: "No playback device was found.",
    });
    expect(t.store.getState().phase).toBe("recording");
    expect(t.store.getState().systemAudioNotice).toBe(
      "No playback device was found."
    );
    // The notice belongs to the take: it is gone after stop.
    await t.store.getState().stop();
    expect(t.store.getState().systemAudioNotice).toBeNull();
    // The choice itself is kept for the next take.
    expect(t.store.getState().systemAudio).toBe(true);
  });

  test("a device lost mid-take is shown and the take goes on", async () => {
    const t = setup();
    await t.store.getState().connect();
    expect(t.hasSystemAudioListener()).toBe(true);
    await startTake(t, true, { ...SESSION, systemAudio: true });
    t.loseSystemAudio("System audio stopped.");
    expect(t.store.getState().systemAudioNotice).toBe("System audio stopped.");
    expect(t.store.getState().phase).toBe("recording");
    await t.store.getState().pause();
    expect(t.store.getState().systemAudioNotice).toBe("System audio stopped.");
  });

  test("a late loss event without a session is ignored", async () => {
    const t = setup();
    await t.store.getState().connect();
    t.loseSystemAudio("System audio stopped.");
    expect(t.store.getState().systemAudioNotice).toBeNull();
    await startTake(t, true);
    await t.store.getState().discard();
    t.loseSystemAudio("System audio stopped.");
    expect(t.store.getState().systemAudioNotice).toBeNull();
  });

  test("teardown stops listening for system audio events", async () => {
    const t = setup();
    await t.store.getState().connect();
    t.store.getState().teardown();
    expect(t.hasSystemAudioListener()).toBe(false);
  });
});
