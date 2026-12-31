import { describe, expect, test } from "bun:test";
import {
  buildHudState,
  captureShortcutLabel,
  type ShortcutReport,
  type SnapshotInput,
  type SnapshotRecorder,
} from "@/studio/capture-bridge/hud-snapshot";
import {
  CAPTURE_SHORTCUT_KEYS,
  type CaptureSettings,
  type CaptureShortcutKey,
} from "@/studio/lib/capture-native";
import type { RecordingSession } from "@/studio/lib/native";
import { INITIAL_DROPPED_FRAMES } from "@/studio/recorder/recording-math";

const settings: CaptureSettings = {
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

/** What Rust reports: every shortcut works but the ones in `taken`. */
const reportOf = (
  saved: CaptureSettings,
  taken: CaptureShortcutKey[] = []
): ShortcutReport => ({
  settings: saved,
  availability: Object.fromEntries(
    CAPTURE_SHORTCUT_KEYS.map((name) => [
      name,
      {
        label: saved.shortcuts[name],
        available: !taken.includes(name),
        error: null,
      },
    ])
  ) as ShortcutReport["availability"],
});

const idle: SnapshotRecorder = {
  phase: "setup",
  target: { kind: "display", displayId: "main" },
  fps: 60,
  countdownRemaining: 0,
  cameraDeviceId: null,
  microphoneDeviceId: "",
  cameraStream: null,
  microphoneStream: null,
  cameraError: null,
  microphoneError: null,
  systemAudio: false,
  status: null,
  statusReceivedAtMs: 0,
  session: null,
  countdownEndEpochMs: null,
  dropped: INITIAL_DROPPED_FRAMES,
  actionError: null,
  systemAudioNotice: null,
  error: null,
};

const input = (patch: Partial<SnapshotInput> = {}): SnapshotInput => ({
  recorder: idle,
  mode: "display",
  displays: [],
  displayChoice: null,
  askDiscard: false,
  systemAudioSupported: true,
  readinessNotice: null,
  toolbarRequest: 0,
  cameras: [{ deviceId: "cam", label: "FaceTime HD" }],
  microphones: [],
  report: reportOf(settings),
  nowMs: 10_000,
  isMac: false,
  ...patch,
});

const session = (patch: Partial<RecordingSession> = {}): RecordingSession => ({
  sessionId: "s",
  projectId: "p",
  projectDir: "/rec/p",
  startedAtEpochMs: 1000,
  capture: {} as RecordingSession["capture"],
  ...patch,
});

describe("buildHudState", () => {
  test("copies the setup choices and devices", () => {
    const state = buildHudState(input());
    expect(state.phase).toBe("setup");
    expect(state.target).toEqual({ kind: "display", displayId: "main" });
    expect(state.microphoneDeviceId).toBe("");
    expect(state.cameraDeviceId).toBeNull();
    expect(state.cameras).toEqual([{ deviceId: "cam", label: "FaceTime HD" }]);
    expect(state.systemAudioSupported).toBe(true);
    expect(state.showPreview).toBe(true);
    expect(state.notice).toBeNull();
  });

  test("the elapsed time inputs leave out the countdown head", () => {
    const state = buildHudState(
      input({
        recorder: {
          ...idle,
          phase: "recording",
          session: session(),
          countdownEndEpochMs: 4000,
          status: { phase: "recording", elapsedMs: 9000, droppedFrames: 0 },
          statusReceivedAtMs: 9500,
        },
      })
    );
    expect(state.elapsed).toEqual({
      statusElapsedMs: 9000,
      receivedAtMs: 9500,
      running: true,
      headMs: 3000,
    });
  });

  test("a paused take does not run the clock", () => {
    const state = buildHudState(
      input({
        recorder: {
          ...idle,
          phase: "paused",
          session: session(),
          status: { phase: "paused", elapsedMs: 9000, droppedFrames: 0 },
        },
      })
    );
    expect(state.elapsed.running).toBe(false);
  });

  test("the permanent record key is also the stop key", () => {
    const state = buildHudState(input());
    expect(state.hotkeys.record).toBe("Alt+Shift+R");
    expect(state.hotkeys.stop).toBe("Alt+Shift+R");
    expect(state.hotkeys.toggleToolbar).toBe("Alt+Shift+T");
    expect(state.hotkeys.pause).toBe("Ctrl+Shift+P");
  });

  test("without capture shortcuts the recording keys are the session's", () => {
    const state = buildHudState(
      input({
        report: reportOf({ ...settings, shortcutsEnabled: false }),
        isMac: true,
        recorder: {
          ...idle,
          phase: "recording",
          session: session({
            hotkeys: {
              pause: { label: "Option+Shift+P", available: true },
              stop: { label: "Option+Shift+R", available: true },
              cancel: { label: "Option+Shift+X", available: true },
            },
          }),
        },
      })
    );
    expect(state.hotkeys.record).toBe("");
    expect(state.hotkeys.pause).toBe("Option+Shift+P");
    expect(state.hotkeys.stop).toBe("Option+Shift+R");
    expect(state.hotkeys.cancel).toBe("Option+Shift+X");
  });

  test("a stop key of its own wins over the record key", () => {
    const state = buildHudState(
      input({
        recorder: {
          ...idle,
          phase: "recording",
          session: session({
            hotkeys: {
              pause: { label: "", available: false },
              stop: { label: "Alt+Shift+Q", available: true },
              cancel: { label: "", available: false },
            },
          }),
        },
      })
    );
    expect(state.hotkeys.stop).toBe("Alt+Shift+Q");
    expect(state.hotkeys.cancel).toBe("");
    expect(state.notice).toBeNull();
  });

  test("a shortcut that another app holds is not shown", () => {
    const taken: CaptureShortcutKey[] = ["record", "screenshotArea"];
    const state = buildHudState(input({ report: reportOf(settings, taken) }));
    expect(state.hotkeys.record).toBe("");
    expect(state.hotkeys.screenshotArea).toBe("");
    // The key of the app itself stops a take instead.
    expect(state.hotkeys.stop).toBe("Ctrl+Shift+R");
    expect(state.hotkeys.toggleToolbar).toBe("Alt+Shift+T");
  });

  test("the display choice and the delete question reach the toolbar", () => {
    const displayChoice = { chosen: "b", unplugged: false, current: "b" };
    const state = buildHudState(input({ displayChoice, askDiscard: true }));
    expect(state.displayChoice).toEqual(displayChoice);
    expect(state.askDiscard).toBe(true);
  });

  test("errors and notices become one sentence list", () => {
    const state = buildHudState(
      input({
        readinessNotice: "Finish the setup.",
        recorder: {
          ...idle,
          phase: "error",
          error: "The recording could not start.",
          systemAudioNotice: "No system audio.",
        },
      })
    );
    expect(state.notice).toBe(
      "The recording could not start. Finish the setup. No system audio."
    );
  });

  test("a lost screen capture says why", () => {
    const captureLost = "The screen capture stopped on its own.";
    const paused = { phase: "paused", elapsedMs: 9000, droppedFrames: 0 };
    const recorder = { ...idle, phase: "paused", session: session() } as const;
    const lost = { ...paused, captureLost } as SnapshotRecorder["status"];
    expect(
      buildHudState(input({ recorder: { ...recorder, status: lost } })).notice
    ).toBe(captureLost);
    const byUser = paused as SnapshotRecorder["status"];
    expect(
      buildHudState(input({ recorder: { ...recorder, status: byUser } })).notice
    ).toBeNull();
  });

  test("a microphone that goes away during a take is said at once", () => {
    const recorder = {
      ...idle,
      phase: "recording",
      session: session(),
    } as const;
    const live = buildHudState(
      input({ recorder: { ...recorder, microphoneStream: {} as MediaStream } })
    );
    expect(live.microphoneLive).toBe(true);
    expect(live.notice).toBeNull();
    const lost = buildHudState(
      input({
        recorder: {
          ...recorder,
          microphoneError: "The microphone was disconnected.",
        },
      })
    );
    expect(lost.microphoneLive).toBe(false);
    expect(lost.notice).toBe(
      "The microphone was disconnected. The recording goes on without it."
    );
  });

  test("dropped frames warn while the counter grew recently", () => {
    const state = buildHudState(
      input({
        recorder: {
          ...idle,
          dropped: { count: 12, lastIncreaseAtMs: 9000 },
        },
      })
    );
    expect(state.droppingFrames).toBe(true);
  });
});

test("captureShortcutLabel is empty when the shortcut does nothing", () => {
  expect(captureShortcutLabel(reportOf(settings), "screenshotArea", true)).toBe(
    "Option+Shift+S"
  );
  expect(captureShortcutLabel(null, "record", false)).toBe("");
  const unbound = { ...settings.shortcuts, record: "" };
  expect(
    captureShortcutLabel(
      reportOf({ ...settings, shortcuts: unbound }),
      "record",
      false
    )
  ).toBe("");
  expect(
    captureShortcutLabel(reportOf(settings, ["record"]), "record", false)
  ).toBe("");
});
