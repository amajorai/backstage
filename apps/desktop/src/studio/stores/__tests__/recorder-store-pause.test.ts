import { describe, expect, test } from "bun:test";
import type { RecordingStatus } from "@/studio/lib/native";
import {
  deferred,
  flush,
  setup,
  status,
} from "@/studio/stores/__tests__/recorder-store-fixtures";

describe("recorder store: pause and resume of the devices", () => {
  test("the devices pause after the screen and resume before it", async () => {
    const pausing = deferred<RecordingStatus>();
    const resuming = deferred<RecordingStatus>();
    const t = setup({
      pauseRecording: () => pausing.promise,
      resumeRecording: () => resuming.promise,
    });
    await t.startTake();

    const paused = t.state().pause();
    await flush();
    expect(t.trackEvents).toEqual([]);
    pausing.resolve(status("paused"));
    await paused;
    expect(t.trackEvents).toEqual(["pause"]);

    const resumed = t.state().resume();
    await flush();
    expect(t.trackEvents).toEqual(["pause", "resume"]);
    expect(t.state().phase).toBe("paused");
    resuming.resolve(status("recording"));
    await resumed;
    expect(t.trackEvents).toEqual(["pause", "resume"]);
    expect(t.state().phase).toBe("recording");
  });

  test("a pause that fails leaves the devices recording", async () => {
    const t = setup({
      pauseRecording: () => Promise.reject(new Error("busy")),
    });
    await t.startTake();
    await t.state().pause();
    expect(t.trackEvents).toEqual([]);
    expect(t.state().phase).toBe("recording");
    expect(t.state().actionError).toBe("Could not pause. busy");
  });

  test("a resume that fails pauses the devices again", async () => {
    const t = setup({
      resumeRecording: () =>
        Promise.reject(new Error("The display is not connected.")),
    });
    await t.startTake();
    await t.state().pause();
    await t.state().resume();
    expect(t.trackEvents).toEqual(["pause", "resume", "pause"]);
    expect(t.state().phase).toBe("paused");
    expect(t.state().actionError).toBe(
      "Could not resume. The display is not connected."
    );
    // The take can still be saved.
    expect((await t.state().stop())?.projectId).toBe("p1");
  });
});
