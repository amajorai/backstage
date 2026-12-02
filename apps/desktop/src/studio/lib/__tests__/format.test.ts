import { describe, expect, test } from "bun:test";
import {
  formatPercent,
  formatRulerLabel,
  formatSpeed,
  formatTime,
  frameMs,
  rulerSteps,
} from "@/studio/lib/format";

describe("formatTime", () => {
  test("shows minutes, seconds and centiseconds", () => {
    expect(formatTime(0)).toBe("0:00.00");
    expect(formatTime(61_234)).toBe("1:01.23");
    expect(formatTime(599_999)).toBe("9:59.99");
    expect(formatTime(4_500_000)).toBe("75:00.00");
  });

  test("floors instead of rounding up past the real time", () => {
    expect(formatTime(999.9)).toBe("0:00.99");
    expect(formatTime(300)).toBe("0:00.30");
    expect(formatTime(0.1 + 0.2)).toBe("0:00.00");
  });

  test("negative and invalid times show as zero", () => {
    expect(formatTime(-500)).toBe("0:00.00");
    expect(formatTime(Number.NaN)).toBe("0:00.00");
  });
});

describe("formatRulerLabel", () => {
  test("whole second steps show m:ss", () => {
    expect(formatRulerLabel(65_000, 5000)).toBe("1:05");
  });

  test("finer steps add the digits they need", () => {
    expect(formatRulerLabel(1500, 500)).toBe("0:01.5");
    expect(formatRulerLabel(1250, 50)).toBe("0:01.25");
  });
});

describe("rulerSteps", () => {
  test("labels never come closer than the minimum spacing", () => {
    for (const pps of [1, 7, 30, 100, 333, 2000, 12_000]) {
      const { majorMs, minorMs } = rulerSteps(pps, 72);
      expect((majorMs / 1000) * pps).toBeGreaterThanOrEqual(72);
      expect(majorMs % minorMs).toBe(0);
    }
  });

  test("picks the finest step that fits", () => {
    // 100 px per second: 1 s is 100 px apart, 500 ms only 50 px.
    expect(rulerSteps(100, 72).majorMs).toBe(1000);
    expect(rulerSteps(100, 72).minorMs).toBe(200);
    // 20 px per second: 5 s is 100 px apart, 2 s only 40 px.
    expect(rulerSteps(20, 72).majorMs).toBe(5000);
  });

  test("a very zoomed out timeline uses the coarsest step", () => {
    expect(rulerSteps(0.0001, 72).majorMs).toBe(3_600_000);
    // A broken scale is treated as 1 px per second.
    expect(rulerSteps(0, 72).majorMs).toBe(120_000);
  });
});

describe("small formatters", () => {
  test("speed, percent and frame length", () => {
    expect(formatSpeed(1)).toBe("1x");
    expect(formatSpeed(0.5)).toBe("0.5x");
    expect(formatSpeed(1.25)).toBe("1.25x");
    expect(formatPercent(0.06)).toBe("6%");
    expect(frameMs(60)).toBeCloseTo(16.6667, 3);
    expect(frameMs(0)).toBeCloseTo(33.3333, 3);
  });
});
