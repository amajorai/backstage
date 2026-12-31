import { describe, expect, test } from "bun:test";
import { waitForDevices } from "@/studio/capture-bridge/device-wait";
import {
  fakeStream,
  flush,
} from "@/studio/stores/__tests__/recorder-store-fixtures";
import { createRecorderStore } from "@/studio/stores/recorder-store";
import type { RecorderDeps } from "@/studio/stores/recorder-store/types";

/** A recorder with only the devices behind it; no take starts here. */
const setup = (
  getUserMedia: RecorderDeps["getUserMedia"] = () =>
    Promise.resolve(fakeStream().stream)
) => {
  const asked: MediaStreamConstraints[] = [];
  const store = createRecorderStore({
    getUserMedia: (constraints) => {
      asked.push(constraints);
      return getUserMedia(constraints);
    },
  } as RecorderDeps);
  return { store, state: store.getState, asked };
};

const refuse = (name: string): Promise<MediaStream> =>
  Promise.reject(Object.assign(new Error(name), { name }));

describe("waitForDevices", () => {
  test("nothing chosen: no message, no device opened, no wait", async () => {
    const t = setup();
    t.state().openSetup();
    let answer: string | null | undefined;
    waitForDevices(t.store).then((value) => {
      answer = value;
    });
    // Only promise steps, no timer.
    await flush();
    expect(answer).toBeNull();
    expect(t.asked).toHaveLength(0);
  });

  test("devices that open in time need no message", async () => {
    const t = setup();
    t.state().setCameraDeviceId("cam1");
    t.state().setMicrophoneDeviceId("mic1");
    t.state().openSetup();
    expect(await waitForDevices(t.store)).toBeNull();
    // The wait opened none of them a second time.
    expect(t.asked).toHaveLength(2);
  });

  test("names each device that failed and why", async () => {
    const t = setup((constraints) =>
      refuse(constraints.video ? "NotFoundError" : "NotReadableError")
    );
    t.state().setCameraDeviceId("cam1");
    t.state().setMicrophoneDeviceId("mic1");
    t.state().openSetup();
    const notice = await waitForDevices(t.store);
    expect(notice).toStartWith("The recording did not start.");
    expect(notice).toContain("This camera is not connected any more.");
    expect(notice).toContain("The microphone is busy");
    expect(notice).toContain('Choose "No microphone" to record without it.');
  });

  test("a device that is still opening when the wait ends is named", async () => {
    const t = setup(() => new Promise(() => undefined));
    t.state().setMicrophoneDeviceId("mic1");
    t.state().openSetup();
    const notice = await waitForDevices(t.store, 5);
    expect(notice).toContain("The microphone is not ready yet.");
    expect(notice).not.toContain("camera");
  });

  test("a device that failed before is tried again", async () => {
    let busy = true;
    const t = setup(() =>
      busy ? refuse("NotReadableError") : Promise.resolve(fakeStream().stream)
    );
    t.state().setMicrophoneDeviceId("mic1");
    t.state().openSetup();
    expect(await waitForDevices(t.store)).toContain("The microphone is busy");
    busy = false;
    expect(await waitForDevices(t.store)).toBeNull();
    expect(t.state().microphoneStream).not.toBeNull();
    expect(t.state().microphoneError).toBeNull();
  });
});
