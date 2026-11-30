import { describe, expect, test } from "bun:test";
import {
  deferred,
  fakeStream,
  flush,
  setup,
} from "@/studio/stores/__tests__/recorder-store-fixtures";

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
