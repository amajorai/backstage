import { describe, expect, test } from "bun:test";
import {
  type CaptureBridgeState,
  useCaptureBridgeStore,
} from "@/studio/capture-bridge/capture-bridge-store";
import { createRecorderFollower } from "@/studio/capture-bridge/follow-recorder";
import {
  flush,
  setup,
} from "@/studio/stores/__tests__/recorder-store-fixtures";
import type { RecorderState } from "@/studio/stores/recorder-store/types";

const TOOLBAR = { hudVisible: true, presentation: "toolbar" } as const;

/** A follower whose calls are logged, and a way to move the recorder. */
const harness = (
  bridgePatch: Partial<CaptureBridgeState> = {},
  { recorderOpen = false } = {}
) => {
  const log: string[] = [];
  let bridge: CaptureBridgeState = {
    ...useCaptureBridgeStore.getInitialState(),
    ...bridgePatch,
  };
  const step = (name: string) => (): Promise<void> => {
    log.push(name);
    return Promise.resolve();
  };
  const follow = createRecorderFollower({
    bridge: () => bridge,
    setBridge: (patch) => {
      bridge = { ...bridge, ...patch };
    },
    recorderOpen: () => recorderOpen,
    appInFront: () => false,
    showToolbar: step("showToolbar"),
    overlayHide: step("overlayHide"),
    overlaySetPassthrough: (on) => step(`passthrough ${on}`)(),
    syncSetup: () => log.push(`syncSetup ${bridge.takeFromCapture}`),
    logFailure: () => () => undefined,
  });
  const recorder: RecorderState = {
    ...setup().state(),
    openSetup: () => log.push("openSetup"),
  };
  return {
    log,
    bridge: () => bridge,
    move: async (
      from: RecorderState["phase"],
      to: RecorderState["phase"],
      patch: Partial<RecorderState> = {}
    ) => {
      follow(
        { ...recorder, ...patch, phase: to },
        { ...recorder, phase: from }
      );
      await flush();
    },
  };
};

describe("a countdown that begins", () => {
  test("takes an open area picker away and an old reason with it", async () => {
    const h = harness({ ...TOOLBAR, readinessNotice: "Set up first." });
    await h.move("setup", "countdown");
    expect(h.log).toEqual(["overlayHide", "passthrough false"]);
    expect(h.bridge().readinessNotice).toBeNull();
  });

  test("keeps the outline of its own area", async () => {
    const h = harness({
      ...TOOLBAR,
      takeFromCapture: true,
      regionOutline: true,
    });
    await h.move("setup", "countdown");
    expect(h.log).toEqual([]);
    expect(h.bridge().regionOutline).toBe(true);
  });

  test("from a shortcut shows the toolbar when it is away", async () => {
    const h = harness({ takeFromCapture: true, regionOutline: true });
    await h.move("setup", "countdown");
    expect(h.log).toEqual(["showToolbar"]);
  });
});

describe("a countdown that is cancelled", () => {
  test("lets the setup close, so camera and microphone go off", async () => {
    const h = harness({ takeFromCapture: true });
    await h.move("countdown", "setup");
    // The take no longer holds the setup open by then.
    expect(h.log).toEqual(["syncSetup false"]);
  });

  test("takes the outline away", async () => {
    const h = harness({ takeFromCapture: true, regionOutline: true });
    await h.move("countdown", "setup");
    expect(h.log).toContain("overlayHide");
    expect(h.bridge()).toMatchObject({
      takeFromCapture: false,
      regionOutline: false,
    });
  });
});

describe("a take that ends", () => {
  test("gives an open New recording window its setup", async () => {
    for (const from of ["finishing", "recording", "error"] as const) {
      const h = harness({}, { recorderOpen: true });
      await h.move(from, "idle");
      expect(h.log).toEqual(["openSetup"]);
    }
  });

  test("opens nothing without the window, or when the window closes", async () => {
    const closed = harness();
    await closed.move("finishing", "idle");
    expect(closed.log).toEqual([]);
    const closing = harness({}, { recorderOpen: true });
    await closing.move("setup", "idle");
    expect(closing.log).toEqual([]);
  });

  test("clears what the capture take left", async () => {
    const h = harness({
      takeFromCapture: true,
      regionOutline: true,
      askDiscard: true,
    });
    await h.move("recording", "finishing");
    expect(h.bridge().askDiscard).toBe(false);
    expect(h.bridge().regionOutline).toBe(true);
    await h.move("finishing", "idle");
    expect(h.log).toEqual(["overlayHide", "passthrough false"]);
    expect(h.bridge().takeFromCapture).toBe(false);
  });
});

test("a microphone lost in the background brings the toolbar up", async () => {
  const h = harness();
  await h.move("recording", "recording", {
    microphoneDeviceId: "mic1",
    microphoneStream: null,
    microphoneError: "The microphone was disconnected.",
  });
  expect(h.log).toEqual(["showToolbar"]);
});
