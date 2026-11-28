import { describe, expect, test } from "bun:test";
import type { CaptureWindow } from "@/studio/lib/native";
import {
  clampRegion,
  DROPPED_WARNING_HOLD_MS,
  defaultRecordingName,
  deviceErrorMessage,
  displayElapsedMs,
  filterWindows,
  formatElapsed,
  headTrimMs,
  INITIAL_DROPPED_FRAMES,
  isDroppingFrames,
  layoutDisplays,
  MIN_REGION_SIDE,
  meterLevel,
  pickRecorderFormat,
  presetRegion,
  trackDroppedFrames,
  trackOffsetMs,
  webviewTrackFileName,
} from "@/studio/recorder/recording-math";

describe("offsets and head trim", () => {
  test("track offset is the recorder start minus the first screen frame", () => {
    expect(trackOffsetMs(10_250, 10_000)).toBe(250);
    expect(trackOffsetMs(9900.4, 10_000)).toBe(-100);
  });

  test("head trim is the countdown end minus the first frame", () => {
    expect(headTrimMs(13_000, 10_000, 60_000)).toBe(3000);
  });

  test("no countdown or a countdown that ended before the first frame trims nothing", () => {
    expect(headTrimMs(null, 10_000, 60_000)).toBe(0);
    expect(headTrimMs(9000, 10_000, 60_000)).toBe(0);
    expect(headTrimMs(Number.NaN, 10_000, 60_000)).toBe(0);
  });

  test("a recording shorter than its head keeps every frame", () => {
    expect(headTrimMs(13_000, 10_000, 3010)).toBe(0);
    expect(headTrimMs(13_000, 10_000, 3100)).toBe(3000);
  });
});

describe("elapsed time", () => {
  test("runs on from the last status while recording, minus the head", () => {
    expect(
      displayElapsedMs({
        elapsedMs: 5000,
        receivedAtMs: 1000,
        nowMs: 1400,
        running: true,
        headMs: 3000,
      })
    ).toBe(2400);
  });

  test("stands still while paused and never runs far ahead of a stale status", () => {
    const base = { elapsedMs: 5000, receivedAtMs: 1000, headMs: 0 };
    expect(displayElapsedMs({ ...base, nowMs: 9000, running: false })).toBe(
      5000
    );
    expect(displayElapsedMs({ ...base, nowMs: 9000, running: true })).toBe(
      6500
    );
  });

  test("never goes below zero during the head", () => {
    expect(
      displayElapsedMs({
        elapsedMs: 1000,
        receivedAtMs: 0,
        nowMs: 0,
        running: true,
        headMs: 3000,
      })
    ).toBe(0);
  });

  test("formats as m:ss and h:mm:ss", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(61_999)).toBe("1:01");
    expect(formatElapsed(3_723_000)).toBe("1:02:03");
    expect(formatElapsed(-5)).toBe("0:00");
  });

  test("default name uses the local date and time", () => {
    expect(defaultRecordingName(new Date(2026, 10, 28, 9, 5))).toBe(
      "Recording 28 Nov 2026 09:05"
    );
  });
});

describe("dropped frames", () => {
  test("warns for a while after the counter grows", () => {
    let state = trackDroppedFrames(INITIAL_DROPPED_FRAMES, 0, 0);
    expect(isDroppingFrames(state, 0)).toBe(false);
    state = trackDroppedFrames(state, 4, 1000);
    expect(isDroppingFrames(state, 1000)).toBe(true);
    state = trackDroppedFrames(state, 4, 2000);
    expect(state.lastIncreaseAtMs).toBe(1000);
    expect(isDroppingFrames(state, 1000 + DROPPED_WARNING_HOLD_MS)).toBe(false);
  });

  test("a reset counter does not warn", () => {
    const state = trackDroppedFrames(
      { count: 9, lastIncreaseAtMs: null },
      0,
      5
    );
    expect(state.count).toBe(0);
    expect(isDroppingFrames(state, 5)).toBe(false);
  });
});

describe("regions", () => {
  const display = { width: 2560, height: 1440 };

  test("clamps inside the display with even sizes", () => {
    expect(
      clampRegion({ x: 2000, y: -5, width: 1001, height: 99 }, display)
    ).toEqual({
      x: 1560,
      y: 0,
      width: 1000,
      height: 98,
    });
  });

  test("keeps a minimum size and survives bad numbers", () => {
    const rect = clampRegion(
      { x: Number.NaN, y: 10, width: 3, height: Number.NaN },
      display
    );
    expect(rect.width).toBe(MIN_REGION_SIDE);
    expect(rect.height).toBe(1440);
    expect(rect.x).toBe(0);
    expect(rect.y).toBe(0);
  });

  test("presets are centred and shrink to fit a small display", () => {
    expect(presetRegion("1080p", display)).toEqual({
      x: 320,
      y: 180,
      width: 1920,
      height: 1080,
    });
    const small = presetRegion("1080p", { width: 1366, height: 768 });
    expect(small.width).toBe(1364);
    expect(small.height).toBe(768);
    expect(presetRegion("square", display)).toEqual({
      x: 560,
      y: 0,
      width: 1440,
      height: 1440,
    });
    expect(presetRegion("full", { width: 1367, height: 769 })).toEqual({
      x: 0,
      y: 0,
      width: 1366,
      height: 768,
    });
  });
});

describe("display map and windows", () => {
  test("places displays to scale by their desktop positions", () => {
    const layout = layoutDisplays([
      { id: "a", x: 0, y: 0, width: 2000, height: 1000 },
      { id: "b", x: -1000, y: 500, width: 1000, height: 500 },
    ]);
    expect(layout.aspect).toBe(3);
    expect(layout.items[0]).toEqual({
      id: "a",
      left: 1 / 3,
      top: 0,
      width: 2 / 3,
      height: 1,
    });
    expect(layout.items[1]).toEqual({
      id: "b",
      left: 0,
      top: 0.5,
      width: 1 / 3,
      height: 0.5,
    });
    expect(layoutDisplays([]).items).toEqual([]);
  });

  test("window search matches every word in title or app", () => {
    const windows: CaptureWindow[] = [
      {
        id: "1",
        title: "Inbox - Mail",
        appName: "Outlook",
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        displayId: "d",
      },
      {
        id: "2",
        title: "README.md",
        appName: "Code",
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        displayId: "d",
      },
    ];
    expect(filterWindows(windows, "").length).toBe(2);
    expect(filterWindows(windows, " outlook  inbox ").map((w) => w.id)).toEqual(
      ["1"]
    );
    expect(filterWindows(windows, "code mail")).toEqual([]);
  });
});

describe("devices", () => {
  test("meter maps RMS in dB from -60 to 0", () => {
    expect(meterLevel([])).toBe(0);
    expect(meterLevel(new Float32Array(128))).toBe(0);
    expect(meterLevel([1, -1, 1, -1])).toBe(1);
    expect(meterLevel([0.001, -0.001])).toBeCloseTo(0, 5);
    expect(meterLevel([0.1, -0.1])).toBeCloseTo(2 / 3, 5);
  });

  test("getUserMedia errors become sentences", () => {
    expect(deviceErrorMessage("camera", { name: "NotAllowedError" })).toContain(
      "not allowed to use the camera"
    );
    expect(
      deviceErrorMessage("microphone", { name: "NotReadableError" })
    ).toContain("busy");
    expect(deviceErrorMessage("camera", "weird")).toBe(
      "The camera could not be opened."
    );
  });
});

describe("recorder format", () => {
  test("prefers WebM and falls back to what the webview has", () => {
    expect(pickRecorderFormat("camera", () => true).mimeType).toBe(
      "video/webm;codecs=vp9"
    );
    const mp4Only = pickRecorderFormat(
      "camera",
      (type) => type === "video/mp4"
    );
    expect(mp4Only.extension).toBe("mp4");
    expect(webviewTrackFileName("camera", mp4Only)).toBe("camera-raw.mp4");
    expect(pickRecorderFormat("microphone", () => false)).toEqual({
      mimeType: "",
      extension: "webm",
    });
  });
});
