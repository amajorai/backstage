import { describe, expect, test } from "bun:test";
import {
  buildHudState,
  captureShortcutLabel,
  type SnapshotInput,
  type SnapshotRecorder,
} from "@/studio/capture-bridge/hud-snapshot";
import type { CaptureSettings } from "@/studio/lib/capture-native";
import type { RecordingSession } from "@/studio/lib/native";
import { INITIAL_DROPPED_FRAMES } from "@/studio/recorder/recording-math";

const settings: CaptureSettings = {
  shortcutsEnabled: true,
  shortcuts: {
    screenshotArea: "Alt+Shift+S",
    screenshotDisplay: "Alt+Shift+F",
    toggleToolbar: "Alt+Shift+T",
    record: "Alt+Shift+R",
  },
  hideFromCapture: true,
  copyToClipboard: true,
  showPreview: true,
  saveFolder: null,
};

const idle: SnapshotRecorder = {
  phase: "setup",
  target: { kind: "display", displayId: "main" },
  fps: 60,
  countdownRemaining: 0,
  cameraDeviceId: null,
  microphoneDeviceId: "",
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
  systemAudioSupported: true,
  readinessNotice: null,
  toolbarRequest: 0,
  cameras: [{ deviceId: "cam", label: "FaceTime HD" }],
  microphones: [],
  settings,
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
        settings: { ...settings, shortcutsEnabled: false },
        isMac: true,
        recorder: {
          ...idle,
          phase: "recording",
          session: session({
            hotkeys: {
              pause: { label: "Option+Shift+P", available: true },
              stop: { label: "Option+Shift+R", available: true },
            },
          }),
        },
      })
    );
    expect(state.hotkeys.record).toBe("");
    expect(state.hotkeys.pause).toBe("Option+Shift+P");
    expect(state.hotkeys.stop).toBe("Option+Shift+R");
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

test("captureShortcutLabel is empty when shortcuts are off or unbound", () => {
  expect(captureShortcutLabel(settings, "screenshotArea", true)).toBe(
    "Option+Shift+S"
  );
  expect(captureShortcutLabel(null, "record", false)).toBe("");
  expect(
    captureShortcutLabel(
      { ...settings, shortcuts: { ...settings.shortcuts, record: "" } },
      "record",
      false
    )
  ).toBe("");
});
