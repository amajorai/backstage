import { afterEach, describe, expect, test } from "bun:test";
import {
  clearReadinessNotice,
  hudVisibilityPatch,
  lossNeedsToolbar,
  useCaptureBridgeStore,
} from "@/studio/capture-bridge/capture-bridge-store";
import type { RecorderStatus } from "@/studio/stores/recorder-store/types";

const away = useCaptureBridgeStore.getInitialState();

afterEach(() => {
  useCaptureBridgeStore.setState(away, true);
});

describe("lossNeedsToolbar", () => {
  const shown = {
    ...away,
    hudVisible: true,
    presentation: "toolbar",
  } as const;
  const status: RecorderStatus = {
    phase: "paused",
    elapsedMs: 0,
    droppedFrames: 0,
  };
  const live = {
    phase: "recording",
    status,
    cameraDeviceId: null,
    cameraStream: null,
    cameraError: null,
    microphoneDeviceId: "mic1",
    microphoneStream: {} as MediaStream,
    microphoneError: null,
  } as const;

  test("a lost capture brings the toolbar up only when nothing shows it", () => {
    const byUser = { ...live, phase: "paused" } as const;
    const lost = {
      ...byUser,
      status: { ...status, captureLost: "The display is gone." },
    };
    expect(lossNeedsToolbar(lost, live, away, false)).toBe(true);
    expect(lossNeedsToolbar(lost, live, away, true)).toBe(false);
    expect(lossNeedsToolbar(lost, live, shown, false)).toBe(false);
    expect(lossNeedsToolbar(byUser, live, away, false)).toBe(false);
  });

  test("so does a lost microphone, once", () => {
    const lost = {
      ...live,
      microphoneStream: null,
      microphoneError: "The microphone was disconnected.",
    };
    expect(lossNeedsToolbar(lost, live, away, false)).toBe(true);
    expect(lossNeedsToolbar(lost, live, away, true)).toBe(false);
    expect(lossNeedsToolbar(lost, live, shown, false)).toBe(false);
    // Hidden by the user after that, it stays away.
    expect(lossNeedsToolbar(lost, lost, away, false)).toBe(false);
  });
});

describe("the reason why a take could not start", () => {
  test("goes with the toolbar", () => {
    expect(hudVisibilityPatch(false)).toEqual({
      hudVisible: false,
      presentation: null,
      readinessNotice: null,
    });
    // One that brings the toolbar up stays.
    expect(hudVisibilityPatch(true)).toEqual({ hudVisible: true });
  });

  test("goes when the setup is complete", () => {
    useCaptureBridgeStore.setState({ readinessNotice: "Set up first." });
    clearReadinessNotice();
    expect(useCaptureBridgeStore.getState().readinessNotice).toBeNull();
  });
});
