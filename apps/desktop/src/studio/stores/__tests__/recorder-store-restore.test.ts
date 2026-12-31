import { describe, expect, test } from "bun:test";
import type { RecordingResult, RecordingStatus } from "@/studio/lib/native";
import {
  deferred,
  flush,
  RESULT,
  SESSION,
  setup,
  status,
} from "@/studio/stores/__tests__/recorder-store-fixtures";

/** What Rust says while a take runs that this page did not start. */
const running = (phase: "recording" | "paused"): RecordingStatus => ({
  ...status(phase),
  session: SESSION,
});

const RESULT_WITH_TRACKS: RecordingResult = {
  ...RESULT,
  webviewTracks: [
    { kind: "camera", inputName: "camera-raw.webm", offsetMs: 40 },
    { kind: "microphone", inputName: "microphone-raw.webm", offsetMs: 25 },
  ],
};

describe("recorder store: a take that outlived a reload", () => {
  test("connect brings it back and Stop saves it with the lost devices", async () => {
    const t = setup({
      recordingStatus: async () => running("recording"),
      stopRecording: async () => RESULT_WITH_TRACKS,
    });
    await t.state().connect();
    expect(t.state().phase).toBe("recording");
    expect(t.state().session).toEqual(SESSION);
    expect(t.state().systemAudioNotice).toContain("reloaded");

    const output = await t.state().stop();
    expect(output?.projectId).toBe("p1");
    expect(t.state().phase).toBe("idle");
    const endedEarly = "Backstage reloaded during the recording.";
    expect(t.finishInputs[0].tracks).toEqual([
      {
        kind: "camera",
        ok: true,
        inputName: "camera-raw.webm",
        offsetMs: 40,
        endedEarly,
      },
      {
        kind: "microphone",
        ok: true,
        inputName: "microphone-raw.webm",
        offsetMs: 25,
        endedEarly,
      },
    ]);
  });

  test("a paused take comes back paused and resumes", async () => {
    const t = setup({ recordingStatus: async () => running("paused") });
    await t.state().connect();
    expect(t.state().phase).toBe("paused");
    await t.state().resume();
    expect(t.state().phase).toBe("recording");
  });

  test("an event that came first wins over the older answer", async () => {
    const answer = deferred<RecordingStatus>();
    const t = setup({ recordingStatus: () => answer.promise });
    const connected = t.state().connect();
    await flush();
    t.emit(running("paused"));
    answer.resolve(running("recording"));
    await connected;
    expect(t.state().phase).toBe("paused");
    expect(t.state().status?.phase).toBe("paused");
  });

  test("a take that ended before the answer does not come back", async () => {
    const answer = deferred<RecordingStatus>();
    const t = setup({ recordingStatus: () => answer.promise });
    const connected = t.state().connect();
    await flush();
    t.emit(status("idle"));
    answer.resolve(running("recording"));
    await connected;
    expect(t.state().phase).toBe("idle");
    expect(t.state().session).toBeNull();
  });

  test("nothing running changes nothing", async () => {
    const t = setup();
    t.state().openSetup();
    await t.state().connect();
    expect(t.state().phase).toBe("setup");
    expect(t.state().status).toBeNull();
  });

  test("the devices of an open setup are released", async () => {
    const t = setup({ recordingStatus: async () => running("recording") });
    t.state().openSetup();
    t.state().setCameraDeviceId("cam1");
    await flush();
    await t.state().connect();
    expect(t.state().phase).toBe("recording");
    expect(t.opened[0].tracks[0].stopped).toBe(true);
  });

  test("a discarded take does not come back with a late event", async () => {
    const t = setup({ recordingStatus: async () => running("recording") });
    await t.state().connect();
    await t.state().discard();
    t.emit(running("recording"));
    expect(t.state().phase).toBe("idle");
    expect(t.state().session).toBeNull();
  });

  test("a take of this page is not taken for one from before a reload", async () => {
    const t = setup({ recordingStatus: async () => running("recording") });
    await t.startTake();
    await t.state().connect();
    expect(t.state().systemAudioNotice).toBeNull();
    await t.state().stop();
    expect(t.finishInputs[0].tracks[0]).not.toHaveProperty("endedEarly");
  });

  test("restart keeps the take and says why it cannot", async () => {
    const t = setup({ recordingStatus: async () => running("recording") });
    await t.state().connect();
    await t.state().restart();
    expect(t.state().phase).toBe("recording");
    expect(t.state().actionError).toContain("Could not restart");
    expect(t.log).not.toContain("cancelRecording");
  });
});
