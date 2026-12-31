import { describe, expect, test } from "bun:test";
import {
  fakeStream,
  flush,
  SESSION,
  setup,
  TARGET,
} from "@/studio/stores/__tests__/recorder-store-fixtures";
import { takeDeviceNotice } from "@/studio/stores/recorder-store/setup";

describe("recorder store: a device that goes away during a take", () => {
  test("is said while the take goes on, not only after Stop", async () => {
    const t = setup();
    await t.startTake({ camera: "cam1" });
    expect(takeDeviceNotice(t.state())).toBeNull();
    t.opened[0].tracks[0].end();
    const notice =
      "The camera was disconnected. The recording goes on without it.";
    expect(takeDeviceNotice(t.state())).toBe(notice);
    await t.state().pause();
    expect(takeDeviceNotice(t.state())).toBe(notice);
    await t.state().stop();
    expect(takeDeviceNotice(t.state())).toBeNull();
  });

  test("both devices are named", async () => {
    const t = setup();
    await t.startTake({ camera: "cam1" });
    const both = {
      ...t.state(),
      cameraStream: null,
      cameraError: "The camera was disconnected.",
      microphoneDeviceId: "mic1",
      microphoneStream: null,
      microphoneError: "The microphone was disconnected.",
    };
    expect(takeDeviceNotice(both)).toBe(
      "The camera was disconnected. The microphone was disconnected. The recording goes on without them."
    );
    // Without a reason nothing was lost: a take found again after a reload.
    expect(
      takeDeviceNotice({ ...both, cameraError: null, microphoneError: null })
    ).toBeNull();
  });

  test("restart opens it again", async () => {
    const t = setup();
    await t.startTake({ camera: "cam1" });
    t.opened[0].tracks[0].end();
    expect(t.state().phase).toBe("recording");
    expect(t.state().cameraStream).toBeNull();
    expect(t.state().cameraError).toBe("The camera was disconnected.");

    t.resetSession();
    const restarted = t.state().restart();
    await flush();
    t.resolveSession({ ...SESSION, sessionId: "s2" });
    await restarted;
    expect(t.state().phase).toBe("recording");
    expect(t.opened).toHaveLength(2);
    expect(t.state().cameraStream).toBe(t.opened[1].stream);
    expect(t.state().cameraError).toBeNull();
    expect(t.log.filter((entry) => entry === "tracks:cam:-")).toHaveLength(2);
  });

  test("restart says that it is missing and records nothing without it", async () => {
    const camera = fakeStream();
    let connected = true;
    const t = setup({
      getUserMedia: () =>
        connected
          ? Promise.resolve(camera.stream)
          : Promise.reject(
              Object.assign(new Error("gone"), { name: "NotFoundError" })
            ),
    });
    await t.startTake({ camera: "cam1" });
    connected = false;
    camera.tracks[0].end();
    await t.state().restart();
    expect(t.startCalls).toHaveLength(1);
    expect(t.state().phase).toBe("error");
    expect(t.state().error).toContain("The recording did not start.");
    expect(t.state().error).toContain('Choose "No camera"');
  });

  test("one that goes away in the countdown stops the start", async () => {
    const camera = fakeStream();
    let ticks = 0;
    const t = setup({
      getUserMedia: () => Promise.resolve(camera.stream),
      sleep: () => {
        ticks += 1;
        if (ticks === 2) {
          camera.tracks[0].end();
        }
        return flush();
      },
    });
    t.state().openSetup();
    t.state().setCameraDeviceId("cam1");
    await flush();
    t.state().setTarget(TARGET);
    t.state().setCountdownSeconds(5);
    t.resolveSession();
    await t.state().start();
    expect(ticks).toBe(2);
    expect(t.state().phase).toBe("error");
    expect(t.state().error).toContain("The camera was disconnected.");
    expect(t.trackEvents).toContain("stop");
    expect(t.log).toContain("cancelRecording");
    expect(t.finishInputs).toHaveLength(0);
  });

  test("one that goes away while the capture starts stops it too", async () => {
    const t = setup();
    t.state().openSetup();
    t.state().setCameraDeviceId("cam1");
    await flush();
    t.state().setTarget(TARGET);
    const started = t.state().start();
    await flush();
    t.opened[0].tracks[0].end();
    t.resolveSession();
    await started;
    expect(t.log).toContain("cancelRecording");
    expect(t.state().phase).toBe("error");
    expect(t.state().error).toContain("The camera was disconnected.");
    expect(t.state().session).toBeNull();
  });
});
