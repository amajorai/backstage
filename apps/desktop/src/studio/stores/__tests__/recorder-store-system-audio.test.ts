import { describe, expect, test } from "bun:test";
import type { RecordingSession } from "@/studio/lib/native";
import {
  SESSION,
  setup,
  TARGET,
} from "@/studio/stores/__tests__/recorder-store-fixtures";

describe("recorder store: system audio", () => {
  const startTake = async (
    t: ReturnType<typeof setup>,
    systemAudio: boolean,
    session: RecordingSession = SESSION
  ) => {
    t.store.getState().openSetup();
    t.store.getState().setTarget(TARGET);
    t.store.getState().setCountdownSeconds(0);
    t.store.getState().setSystemAudio(systemAudio);
    const started = t.store.getState().start();
    t.resolveSession(session);
    await started;
  };

  test("is off by default and not sent to Rust when off", async () => {
    const t = setup();
    expect(t.store.getState().systemAudio).toBe(false);
    await startTake(t, false);
    expect(t.startCalls[0]).not.toHaveProperty("systemAudio");
    expect(t.store.getState().systemAudioNotice).toBeNull();
  });

  test("the switch asks Rust for system audio", async () => {
    const t = setup();
    await startTake(t, true, { ...SESSION, systemAudio: true });
    expect(t.startCalls[0].systemAudio).toBe(true);
    expect(t.store.getState().phase).toBe("recording");
    expect(t.store.getState().systemAudioNotice).toBeNull();
  });

  test("a system audio start failure is a notice, and the take records", async () => {
    const t = setup();
    await startTake(t, true, {
      ...SESSION,
      systemAudio: false,
      systemAudioError: "No playback device was found.",
    });
    expect(t.store.getState().phase).toBe("recording");
    expect(t.store.getState().systemAudioNotice).toBe(
      "No playback device was found."
    );
    // The notice belongs to the take: it is gone after stop.
    await t.store.getState().stop();
    expect(t.store.getState().systemAudioNotice).toBeNull();
    // The choice itself is kept for the next take.
    expect(t.store.getState().systemAudio).toBe(true);
  });

  test("a device lost mid-take is shown and the take goes on", async () => {
    const t = setup();
    await t.store.getState().connect();
    expect(t.hasSystemAudioListener()).toBe(true);
    await startTake(t, true, { ...SESSION, systemAudio: true });
    t.loseSystemAudio("System audio stopped.");
    expect(t.store.getState().systemAudioNotice).toBe("System audio stopped.");
    expect(t.store.getState().phase).toBe("recording");
    await t.store.getState().pause();
    expect(t.store.getState().systemAudioNotice).toBe("System audio stopped.");
  });

  test("a late loss event without a session is ignored", async () => {
    const t = setup();
    await t.store.getState().connect();
    t.loseSystemAudio("System audio stopped.");
    expect(t.store.getState().systemAudioNotice).toBeNull();
    await startTake(t, true);
    await t.store.getState().discard();
    t.loseSystemAudio("System audio stopped.");
    expect(t.store.getState().systemAudioNotice).toBeNull();
  });

  test("teardown stops listening for system audio events", async () => {
    const t = setup();
    await t.store.getState().connect();
    t.store.getState().teardown();
    expect(t.hasSystemAudioListener()).toBe(false);
  });
});
