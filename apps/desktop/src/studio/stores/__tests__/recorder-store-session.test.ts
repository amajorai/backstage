import { describe, expect, test } from "bun:test";
import {
  flush,
  SESSION,
  setup,
  status,
  TARGET,
} from "@/studio/stores/__tests__/recorder-store-fixtures";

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
