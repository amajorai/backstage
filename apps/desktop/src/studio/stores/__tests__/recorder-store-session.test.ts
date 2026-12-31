import { describe, expect, test } from "bun:test";
import {
  flush,
  SESSION,
  setup,
  status,
  TARGET,
} from "@/studio/stores/__tests__/recorder-store-fixtures";

const cancelCount = (log: string[]): number =>
  log.filter((entry) => entry === "cancelRecording").length;

describe("recorder store: session", () => {
  test("start runs ffmpeg with the countdown, then records and trims the head", async () => {
    const t = setup();
    const { state } = t;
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
    await t.startTake();
    expect(t.state().phase).toBe("recording");
    expect(t.state().countdownEndEpochMs).toBeNull();
    await t.state().stop();
    expect(t.finishInputs[0].headMs).toBe(0);
  });

  test("start needs a target", async () => {
    const t = setup();
    t.state().openSetup();
    await t.state().start();
    expect(t.startCalls).toHaveLength(0);
    expect(t.state().phase).toBe("setup");
  });

  test("cancel during the countdown cancels a start at once and keeps setup", async () => {
    const t = setup();
    const { state } = t;
    state().openSetup();
    state().setCameraDeviceId("cam1");
    await flush();
    state().setTarget(TARGET);
    const started = state().start();
    await flush();
    const cancelled = state().cancelCountdown();
    expect(state().phase).toBe("setup");
    await flush();
    // Rust hears it while ffmpeg still waits for its first frame.
    expect(cancelCount(t.log)).toBe(1);
    t.resolveSession();
    await Promise.all([started, cancelled]);
    // It came up all the same, so it is cancelled again.
    expect(cancelCount(t.log)).toBe(2);
    expect(t.log.some((entry) => entry.startsWith("tracks:"))).toBe(false);
    expect(state().phase).toBe("setup");
    // The dialog is still open, so the preview stream stays.
    expect(t.opened[0].tracks[0].stopped).toBe(false);
  });

  test("a start that the cancel ended needs no second cancel", async () => {
    const t = setup();
    t.state().openSetup();
    t.state().setTarget(TARGET);
    const started = t.state().start();
    await flush();
    const cancelled = t.state().cancelCountdown();
    await flush();
    t.rejectSession(new Error("cancelled"));
    await Promise.all([started, cancelled]);
    expect(cancelCount(t.log)).toBe(1);
    expect(t.state().phase).toBe("setup");
    expect(t.state().error).toBeNull();
  });

  test("cancel after the session exists stops the webview tracks first", async () => {
    const t = setup({ sleep: () => new Promise(() => undefined) });
    t.state().openSetup();
    t.state().setTarget(TARGET);
    t.state().start();
    t.resolveSession();
    await flush();
    expect(t.state().session).not.toBeNull();
    await t.state().cancelCountdown();
    expect(t.trackEvents).toEqual(["stop"]);
    expect(t.log.at(-1)).toBe("cancelRecording");
    expect(t.state().phase).toBe("setup");
  });

  test("a start that fails ends in error with a sentence and releases devices", async () => {
    const t = setup();
    t.state().openSetup();
    t.state().setMicrophoneDeviceId("mic1");
    await flush();
    t.state().setTarget(TARGET);
    const started = t.state().start();
    t.rejectSession("ffmpeg is not installed");
    await started;
    expect(t.state().phase).toBe("error");
    expect(t.state().error).toBe(
      "The recording could not start. ffmpeg is not installed"
    );
    expect(t.opened[0].tracks[0].stopped).toBe(true);
    t.state().openSetup();
    expect(t.state().phase).toBe("setup");
  });

  test("pause and resume follow the session, also when Rust changes it", async () => {
    const t = setup();
    await t.state().connect();
    await t.startTake();
    await t.state().pause();
    expect(t.state().phase).toBe("paused");
    await t.state().resume();
    expect(t.state().phase).toBe("recording");
    t.emit(status("paused"));
    expect(t.state().phase).toBe("paused");
    expect(t.trackEvents).toEqual(["pause", "resume", "pause"]);
  });

  test("discard cancels the session and releases everything", async () => {
    const t = setup();
    await t.startTake({ camera: "cam1" });
    await t.state().discard();
    expect(t.state().phase).toBe("idle");
    expect(t.log.at(-1)).toBe("cancelRecording");
    expect(t.opened[0].tracks[0].stopped).toBe(true);
  });

  test("a setup that opens during a discard keeps its own devices", async () => {
    const t = setup();
    await t.startTake({ camera: "cam1" });
    const discarded = t.state().discard();
    t.state().openSetup();
    await discarded;
    await flush();
    expect(t.state().phase).toBe("setup");
    expect(t.opened).toHaveLength(2);
    expect(t.opened[0].tracks[0].stopped).toBe(true);
    expect(t.opened[1].tracks[0].stopped).toBe(false);
    expect(t.state().cameraStream).toBe(t.opened[1].stream);
  });

  test("a discard that fails closes the devices of a setup opened meanwhile", async () => {
    const t = setup({
      cancelRecording: () => Promise.reject(new Error("locked")),
    });
    await t.startTake({ camera: "cam1" });
    const discarded = t.state().discard();
    t.state().openSetup();
    await discarded;
    await flush();
    expect(t.state().phase).toBe("error");
    expect(t.state().cameraStream).toBeNull();
    expect(t.opened.every(({ tracks }) => tracks[0].stopped)).toBe(true);
  });

  test("restart cancels the take and records again with the same setup and devices", async () => {
    const t = setup();
    await t.startTake({ camera: "cam1", fps: 30 });
    await t.state().pause();
    t.resetSession();
    const restarted = t.state().restart();
    await flush();
    t.resolveSession({ ...SESSION, sessionId: "s2" });
    await restarted;
    expect(t.state().phase).toBe("recording");
    expect(t.state().session?.sessionId).toBe("s2");
    expect(cancelCount(t.log)).toBe(1);
    expect(t.startCalls).toHaveLength(2);
    expect(t.startCalls[1].target).toEqual(TARGET);
    expect(t.startCalls[1].fps).toBe(30);
    // The camera was not closed and opened again.
    expect(t.opened).toHaveLength(1);
    expect(t.opened[0].tracks[0].stopped).toBe(false);
    expect(t.state().cameraStream).toBe(t.opened[0].stream);
    expect(t.trackEvents).toContain("stop");
  });

  test("restart is ignored outside a running take", async () => {
    const t = setup();
    t.state().openSetup();
    t.state().setTarget(TARGET);
    await t.state().restart();
    expect(t.state().phase).toBe("setup");
    expect(t.log).not.toContain("cancelRecording");
  });

  test("a restart whose cancel fails ends in error", async () => {
    const t = setup({
      cancelRecording: () => Promise.reject(new Error("busy")),
    });
    await t.startTake();
    await t.state().restart();
    expect(t.state().phase).toBe("error");
    expect(t.state().error).toContain("could not be restarted");
    expect(t.startCalls).toHaveLength(1);
  });

  test("a session that dies in Rust becomes an error and stops the devices", async () => {
    const t = setup();
    await t.state().connect();
    await t.state().connect();
    expect(t.hasListener()).toBe(true);
    await t.startTake({ camera: "cam1" });
    t.emit(status("idle"));
    await flush();
    expect(t.state().phase).toBe("error");
    expect(t.state().error).toContain("stopped unexpectedly");
    expect(t.opened[0].tracks[0].stopped).toBe(true);
    t.state().teardown();
    expect(t.hasListener()).toBe(false);
  });

  test("a failing project write ends in error", async () => {
    const t = setup({
      finishRecording: () =>
        Promise.reject(
          new Error("The recording is on disk in C:/rec/p1, but ...")
        ),
    });
    await t.startTake();
    expect(await t.state().stop()).toBeNull();
    expect(t.state().phase).toBe("error");
    expect(t.state().error).toContain("C:/rec/p1");
  });

  test("a double stop writes one project", async () => {
    const t = setup();
    await t.startTake();
    const [a, b] = await Promise.all([t.state().stop(), t.state().stop()]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(t.finishInputs).toHaveLength(1);
  });

  test("dropped frames are tracked from the status", () => {
    const t = setup();
    t.setClock(50_000);
    t.state().applyStatus(status("recording", 3));
    expect(t.state().dropped).toEqual({
      count: 3,
      lastIncreaseAtMs: 50_000,
    });
    expect(t.state().statusReceivedAtMs).toBe(50_000);
  });
});
