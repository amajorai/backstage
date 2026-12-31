import { describe, expect, test } from "bun:test";
import type { CaptureBridgeState } from "@/studio/capture-bridge/capture-bridge-store";
import {
  type CaptureCommandDeps,
  createCaptureCommands,
  toolbarTarget,
} from "@/studio/capture-bridge/hud-commands";
import type { CaptureDisplay, CaptureTarget } from "@/studio/lib/native";
import type { RecorderState } from "@/studio/stores/recorder-store/types";

const DISPLAYS: CaptureDisplay[] = [
  {
    id: "main",
    name: "Main",
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
    scaleFactor: 1,
    isPrimary: true,
  },
];

const REGION: CaptureTarget = {
  kind: "region",
  displayId: "main",
  rect: { x: 10, y: 10, width: 640, height: 360 },
};

/** A recorder and bridge that log every call in order. */
const harness = (
  phase: RecorderState["phase"] = "idle",
  bridgePatch: Partial<CaptureBridgeState> = {},
  notReady: string | null = null,
  currentDisplay: string | null = null,
  missingDevice: string | null = null
) => {
  const log: string[] = [];
  const recorder = {
    phase,
    target: null as CaptureTarget | null,
    setTarget: (target: CaptureTarget | null) => {
      recorder.target = target;
      log.push(`setTarget ${target?.kind ?? "none"}`);
    },
    openSetup: () => {
      recorder.phase = "setup";
      log.push("openSetup");
    },
    start: () => {
      log.push("start");
      return Promise.resolve();
    },
    cancelCountdown: () => {
      log.push("cancelCountdown");
      return Promise.resolve();
    },
    pause: () => {
      log.push("pause");
      return Promise.resolve();
    },
    resume: () => {
      log.push("resume");
      return Promise.resolve();
    },
    setCameraDeviceId: (id: string | null) => log.push(`camera ${id}`),
    setMicrophoneDeviceId: (id: string | null) => log.push(`mic ${id}`),
    setSystemAudio: (on: boolean) => log.push(`systemAudio ${on}`),
  };
  let bridge: CaptureBridgeState = {
    hudVisible: true,
    presentation: "toolbar",
    mode: "display",
    displays: DISPLAYS,
    displayChoice: null,
    systemAudioSupported: true,
    readinessNotice: null,
    toolbarRequest: 0,
    takeFromCapture: false,
    regionOutline: false,
    askDiscard: false,
    ...bridgePatch,
  };
  const step = (name: string) => () => {
    log.push(name);
    return Promise.resolve();
  };
  const deps: CaptureCommandDeps = {
    recorder: () => recorder as unknown as RecorderState,
    bridge: () => bridge,
    setBridge: (patch) => {
      bridge = { ...bridge, ...patch };
    },
    publish: () => log.push("publish"),
    checkReadiness: () => Promise.resolve(notReady),
    waitForDevices: () => {
      log.push("waitForDevices");
      return Promise.resolve(missingDevice);
    },
    openRecorderDialog: () => log.push("openRecorderDialog"),
    focusMain: step("focusMain"),
    showToolbar: (focus) => {
      log.push(`showToolbar ${focus}`);
      return Promise.resolve();
    },
    stop: step("stop"),
    restart: step("restart"),
    discard: step("discard"),
    editScreenshot: (path) => {
      log.push(`edit ${path}`);
      return Promise.resolve();
    },
    overlayHide: step("overlayHide"),
    overlaySetPassthrough: (on) => {
      log.push(`passthrough ${on}`);
      return Promise.resolve();
    },
    currentDisplay: () => Promise.resolve(currentDisplay),
    chooseDisplay: (displayId) => {
      log.push(`chooseDisplay ${displayId}`);
      return Promise.resolve({
        chosen: displayId,
        unplugged: false,
        current: displayId ?? "main",
      });
    },
    rememberArea: ({ displayId }) => {
      log.push(`rememberArea ${displayId}`);
      return Promise.resolve();
    },
    refreshSources: step("refreshSources"),
    syncSetup: () => log.push("syncSetup"),
    logFailure: () => () => undefined,
  };
  return {
    log,
    recorder,
    bridge: () => bridge,
    commands: createCaptureCommands(deps),
  };
};

describe("toolbarTarget", () => {
  test("Display mode records the chosen or primary display", () => {
    expect(toolbarTarget("display", null, DISPLAYS)).toEqual({
      kind: "display",
      displayId: "main",
    });
    expect(
      toolbarTarget("display", { kind: "display", displayId: "x" }, [])
    ).toEqual({ kind: "display", displayId: "x" });
    expect(toolbarTarget("display", null, [])).toBeNull();
  });

  test("Window and Area need a picked target of their kind", () => {
    expect(toolbarTarget("window", REGION, DISPLAYS)).toBeNull();
    expect(toolbarTarget("area", REGION, DISPLAYS)).toEqual(REGION);
    expect(
      toolbarTarget("window", { kind: "window", windowId: "w" }, DISPLAYS)
    ).toEqual({ kind: "window", windowId: "w" });
  });
});

describe("startWithTarget", () => {
  test("an area take opens the setup, waits for devices, goes click-through, starts", async () => {
    const { log, bridge, commands } = harness("idle");
    await commands.run({ type: "startWithTarget", target: REGION });
    expect(log).toEqual([
      "rememberArea main",
      "setTarget region",
      "openSetup",
      "waitForDevices",
      "passthrough true",
      "start",
    ]);
    expect(bridge()).toMatchObject({
      takeFromCapture: true,
      regionOutline: true,
      mode: "area",
    });
  });

  test("a window take keeps the open setup and needs no outline", async () => {
    const { log, bridge, commands } = harness("setup");
    await commands.run({
      type: "startWithTarget",
      target: { kind: "window", windowId: "w" },
    });
    expect(log).toEqual(["setTarget window", "waitForDevices", "start"]);
    expect(bridge().regionOutline).toBe(false);
    expect(bridge().mode).toBe("window");
  });

  test("without ffmpeg the record dialog opens instead and the overlay goes", async () => {
    const { log, bridge, commands } = harness("idle", {}, "Set up first.");
    await commands.run({ type: "startWithTarget", target: REGION });
    expect(log).toEqual([
      "rememberArea main",
      "overlayHide",
      "openRecorderDialog",
      "focusMain",
    ]);
    expect(bridge().readinessNotice).toBe("Set up first.");
    expect(bridge().takeFromCapture).toBe(false);
  });

  test("an area picked while the last take is saved only closes the overlay", async () => {
    const { commands, log } = harness("finishing");
    await commands.run({ type: "startWithTarget", target: REGION });
    expect(log).toEqual(["overlayHide"]);
  });

  test("an area picked while a take runs only closes the overlay", async () => {
    for (const phase of ["countdown", "recording", "paused"] as const) {
      const { commands, log } = harness(phase);
      await commands.run({ type: "startWithTarget", target: REGION });
      expect(log).toEqual(["overlayHide"]);
    }
  });

  test("a take that began while the devices opened keeps its own overlay", async () => {
    const { bridge, commands, log, recorder } = harness("idle");
    recorder.openSetup = () => {
      recorder.phase = "countdown";
    };
    await commands.run({ type: "startWithTarget", target: REGION });
    expect(log).toEqual([
      "rememberArea main",
      "setTarget region",
      "waitForDevices",
    ]);
    expect(bridge().regionOutline).toBe(false);
  });

  test("nothing starts while a take runs", async () => {
    const { log, commands } = harness("recording");
    await commands.run({
      type: "startWithTarget",
      target: { kind: "window", windowId: "w" },
    });
    expect(log).toEqual([]);
  });
});

describe("a chosen device that is not ready", () => {
  const MISSING = "The microphone is busy.";

  test("stops an area take, names the device and takes the overlay away", async () => {
    const { log, bridge, commands } = harness("idle", {}, null, null, MISSING);
    await commands.run({ type: "startWithTarget", target: REGION });
    expect(log).toEqual([
      "rememberArea main",
      "setTarget region",
      "openSetup",
      "waitForDevices",
      "overlayHide",
    ]);
    expect(bridge()).toMatchObject({
      readinessNotice: MISSING,
      takeFromCapture: false,
      regionOutline: false,
    });
  });

  test("a shortcut brings the toolbar up to say it", async () => {
    const away = { hudVisible: false, presentation: null };
    const { log, bridge, commands } = harness(
      "idle",
      away,
      null,
      null,
      MISSING
    );
    await commands.recordShortcut();
    expect(log).toEqual([
      "setTarget display",
      "openSetup",
      "waitForDevices",
      "showToolbar false",
    ]);
    expect(bridge().readinessNotice).toBe(MISSING);
  });

  test("another choice of device takes the sentence away", async () => {
    for (const type of ["setCamera", "setMicrophone"] as const) {
      const { bridge, commands } = harness("setup", {
        readinessNotice: MISSING,
      });
      await commands.run({ type, deviceId: null });
      expect(bridge().readinessNotice).toBeNull();
    }
  });
});

describe("other commands", () => {
  test("hello publishes at once and refreshes the sources", async () => {
    const { log, commands } = harness();
    await commands.run({ type: "hello" });
    expect(log).toEqual(["publish", "refreshSources"]);
  });

  test("setters reach the recorder and the bridge", async () => {
    const { log, bridge, commands } = harness();
    await commands.run({ type: "setMode", mode: "window" });
    expect(bridge().mode).toBe("window");
    await commands.run({
      type: "setTarget",
      target: { kind: "display", displayId: "main" },
    });
    expect(bridge().mode).toBe("display");
    await commands.run({ type: "setCamera", deviceId: null });
    await commands.run({ type: "setMicrophone", deviceId: "" });
    await commands.run({ type: "setSystemAudio", on: true });
    expect(log).toEqual([
      "setTarget display",
      "camera null",
      "mic ",
      "systemAudio true",
    ]);
  });

  test("a display choice is remembered and becomes the target", async () => {
    const { log, bridge, recorder, commands } = harness();
    await commands.run({ type: "setDisplay", displayId: "second" });
    expect(log).toEqual(["chooseDisplay second", "setTarget display"]);
    expect(recorder.target).toEqual({ kind: "display", displayId: "second" });
    expect(bridge().displayChoice?.chosen).toBe("second");
  });

  test("a display choice in Area mode leaves the target alone", async () => {
    const { log, commands } = harness("idle", { mode: "area" });
    await commands.run({ type: "setDisplay", displayId: null });
    expect(log).toEqual(["chooseDisplay null"]);
  });

  test("session controls and the screenshot editor", async () => {
    const { log, commands } = harness("recording");
    for (const type of [
      "pause",
      "resume",
      "stop",
      "restart",
      "discard",
      "cancelCountdown",
      "openApp",
    ] as const) {
      await commands.run({ type });
    }
    await commands.run({ type: "editScreenshot", path: "/p/a.png" });
    expect(log).toEqual([
      "pause",
      "resume",
      "stop",
      "restart",
      "discard",
      "cancelCountdown",
      "focusMain",
      "edit /p/a.png",
    ]);
  });

  test("the HUD's presentation is kept and the setup follows it", async () => {
    const { log, bridge, commands } = harness();
    await commands.run({ type: "hudPresentation", presentation: "preview" });
    expect(bridge().presentation).toBe("preview");
    expect(log).toEqual(["syncSetup"]);
  });
});

describe("the shortcuts for one display and for deleting", () => {
  test("a display starts at once, whatever the toolbar's mode", async () => {
    const { log, recorder, commands } = harness("idle", { mode: "window" });
    await commands.recordDisplay("second");
    expect(recorder.target).toEqual({ kind: "display", displayId: "second" });
    expect(log).toEqual([
      "setTarget display",
      "openSetup",
      "waitForDevices",
      "start",
    ]);
  });

  test("a second press stops the take", async () => {
    const { log, commands } = harness("recording");
    await commands.recordDisplay("second");
    expect(log).toEqual(["stop"]);
  });

  test("deleting asks on the toolbar first", async () => {
    const { log, bridge, commands } = harness("recording");
    await commands.cancelRecording();
    expect(log).toEqual(["showToolbar true"]);
    expect(bridge().askDiscard).toBe(true);
    await commands.run({ type: "keepTake" });
    expect(bridge().askDiscard).toBe(false);
    expect(log).toEqual(["showToolbar true"]);
  });

  test("deleting ends a countdown and does nothing without a take", async () => {
    const counting = harness("countdown");
    await counting.commands.cancelRecording();
    expect(counting.log).toEqual(["cancelCountdown"]);
    const idle = harness("idle");
    await idle.commands.cancelRecording();
    expect(idle.log).toEqual([]);
  });
});

describe("the record shortcut", () => {
  test("Display mode records the display Rust names", async () => {
    const { recorder, commands } = harness("idle", {}, null, "second");
    await commands.recordShortcut();
    expect(recorder.target).toEqual({ kind: "display", displayId: "second" });
  });

  test("idle in Display mode starts the display at once", async () => {
    const { log, commands } = harness("idle");
    await commands.recordShortcut();
    expect(log).toEqual([
      "setTarget display",
      "openSetup",
      "waitForDevices",
      "start",
    ]);
  });

  test("idle in Window mode without a window shows the toolbar", async () => {
    const { log, commands } = harness("idle", { mode: "window" });
    await commands.recordShortcut();
    expect(log).toEqual(["showToolbar true"]);
  });

  test("cancels the countdown and stops a running take", async () => {
    const counting = harness("countdown");
    await counting.commands.recordShortcut();
    expect(counting.log).toEqual(["cancelCountdown"]);
    const paused = harness("paused");
    await paused.commands.recordShortcut();
    expect(paused.log).toEqual(["stop"]);
    const finishing = harness("finishing");
    await finishing.commands.recordShortcut();
    expect(finishing.log).toEqual([]);
  });
});
