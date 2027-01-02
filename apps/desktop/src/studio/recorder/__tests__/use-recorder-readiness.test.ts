import { describe, expect, test } from "bun:test";
import type { CaptureCapabilities, FfmpegStatus } from "@/studio/lib/native";
import {
  recorderIsReady,
  setupIsSolved,
} from "@/studio/recorder/use-recorder-readiness";

const ffmpeg = (state: FfmpegStatus["state"]) => ({ state }) as FfmpegStatus;
const capabilities = {
  screen: true,
  permission: "granted",
} as CaptureCapabilities;

describe("recorder readiness", () => {
  test("needs the video tools and a screen that can be captured", () => {
    const ready = ffmpeg("ready");
    const missing = ffmpeg("missing");
    const noScreen = { ...capabilities, screen: false };
    const isReady = recorderIsReady;
    expect(isReady({ ffmpeg: ready, capabilities })).toBe(true);
    expect(isReady({ ffmpeg: missing, capabilities })).toBe(false);
    expect(isReady({ ffmpeg: ready, capabilities: null })).toBe(false);
    expect(isReady({ ffmpeg: ready, capabilities: noScreen })).toBe(false);
  });

  test("an answer from the last time the dialog was open solves nothing", () => {
    const readiness = { ffmpeg: ffmpeg("ready"), capabilities };
    expect(setupIsSolved({ ...readiness, answered: false })).toBe(false);
    expect(setupIsSolved({ ...readiness, answered: true })).toBe(true);
  });

  test("a fresh answer that the tools are missing solves nothing", () => {
    expect(
      setupIsSolved({ ffmpeg: ffmpeg("missing"), capabilities, answered: true })
    ).toBe(false);
  });
});
