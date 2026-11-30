import { describe, expect, test } from "bun:test";
import {
  SESSION,
  setup,
} from "@/studio/stores/__tests__/recorder-store-fixtures";

describe("recorder store: system audio", () => {
  test("is off by default and not sent to Rust when off", async () => {
    const t = setup();
    expect(t.state().systemAudio).toBe(false);
    await t.startTake({ systemAudio: false });
    expect(t.startCalls[0]).not.toHaveProperty("systemAudio");
    expect(t.state().systemAudioNotice).toBeNull();
  });

  test("the switch asks Rust for system audio", async () => {
    const t = setup();
    await t.startTake({
      systemAudio: true,
      session: { ...SESSION, systemAudio: true },
    });
    expect(t.startCalls[0].systemAudio).toBe(true);
    expect(t.state().phase).toBe("recording");
    expect(t.state().systemAudioNotice).toBeNull();
  });

  test("a system audio start failure is a notice, and the take records", async () => {
    const t = setup();
    await t.startTake({
      systemAudio: true,
      session: {
        ...SESSION,
        systemAudio: false,
        systemAudioError: "No playback device was found.",
      },
    });
    expect(t.state().phase).toBe("recording");
    expect(t.state().systemAudioNotice).toBe("No playback device was found.");
    // The notice belongs to the take: it is gone after stop.
    await t.state().stop();
    expect(t.state().systemAudioNotice).toBeNull();
    // The choice itself is kept for the next take.
    expect(t.state().systemAudio).toBe(true);
  });

  test("a device lost mid-take is shown and the take goes on", async () => {
    const t = setup();
    await t.state().connect();
    expect(t.hasSystemAudioListener()).toBe(true);
    await t.startTake({
      systemAudio: true,
      session: { ...SESSION, systemAudio: true },
    });
    t.loseSystemAudio("System audio stopped.");
    expect(t.state().systemAudioNotice).toBe("System audio stopped.");
    expect(t.state().phase).toBe("recording");
    await t.state().pause();
    expect(t.state().systemAudioNotice).toBe("System audio stopped.");
  });

  test("a late loss event without a session is ignored", async () => {
    const t = setup();
    await t.state().connect();
    t.loseSystemAudio("System audio stopped.");
    expect(t.state().systemAudioNotice).toBeNull();
    await t.startTake({ systemAudio: true });
    await t.state().discard();
    t.loseSystemAudio("System audio stopped.");
    expect(t.state().systemAudioNotice).toBeNull();
  });

  test("teardown stops listening for system audio events", async () => {
    const t = setup();
    await t.state().connect();
    t.state().teardown();
    expect(t.hasSystemAudioListener()).toBe(false);
  });
});
