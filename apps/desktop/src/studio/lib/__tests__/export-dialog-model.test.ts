import { describe, expect, test } from "bun:test";
import {
  DEFAULT_EXPORT_CHOICES,
  EXPORT_FPS,
  EXPORT_HEIGHTS,
  exportFileName,
  heightLabel,
  isFpsAllowed,
  isHeightAllowed,
  progressLabel,
  progressPercent,
  withExtension,
  withFormat,
} from "@/studio/lib/export-dialog-model";

describe("withFormat", () => {
  test("a GIF drops sizes and frame rates it cannot have", () => {
    const choices = {
      ...DEFAULT_EXPORT_CHOICES,
      height: 2160,
      fps: 60,
    } as const;
    expect(withFormat(choices, "gif")).toEqual({
      ...choices,
      format: "gif",
      height: 720,
      fps: 30,
    });
  });

  test("MP4 and WebM keep every choice", () => {
    const choices = {
      ...DEFAULT_EXPORT_CHOICES,
      height: 1440,
      fps: 60,
    } as const;
    expect(withFormat(choices, "webm")).toEqual({ ...choices, format: "webm" });
  });
});

describe("allowed choices", () => {
  test("GIF offers only 720p and 30 fps; video formats offer all", () => {
    expect(EXPORT_HEIGHTS.filter((h) => isHeightAllowed("gif", h))).toEqual([
      720,
    ]);
    expect(EXPORT_FPS.filter((f) => isFpsAllowed("gif", f))).toEqual([30]);
    expect(EXPORT_HEIGHTS.filter((h) => isHeightAllowed("mp4", h))).toEqual([
      ...EXPORT_HEIGHTS,
    ]);
  });

  test("labels", () => {
    expect(heightLabel(1080)).toBe("1080p");
    expect(heightLabel(2160)).toBe("4K");
  });
});

describe("exportFileName", () => {
  test("keeps a normal name and adds the extension", () => {
    expect(exportFileName("Launch demo", "mp4")).toBe("Launch demo.mp4");
  });

  test("replaces characters file systems refuse and trims dots", () => {
    expect(exportFileName('a/b\\c:d*e?"f"<g>|h', "webm")).toBe(
      "a b c d e f g h.webm"
    );
    expect(exportFileName("ends with dots...", "gif")).toBe(
      "ends with dots.gif"
    );
    expect(exportFileName(`tab${String.fromCharCode(9)}name`, "mp4")).toBe(
      "tabname.mp4"
    );
  });

  test("falls back for an empty name and caps the length", () => {
    expect(exportFileName("  ", "mp4")).toBe("Recording.mp4");
    expect(exportFileName("x".repeat(500), "mp4")).toBe(
      `${"x".repeat(120)}.mp4`
    );
  });
});

describe("withExtension", () => {
  test("adds the extension once, case blind", () => {
    expect(withExtension("C:\\out\\clip", "mp4")).toBe("C:\\out\\clip.mp4");
    expect(withExtension("C:\\out\\clip.MP4", "mp4")).toBe("C:\\out\\clip.MP4");
    expect(withExtension("/out/clip.mp4", "gif")).toBe("/out/clip.mp4.gif");
  });
});

describe("progress", () => {
  test("percent is whole, clamped and 100 while finishing", () => {
    expect(progressPercent(null)).toBe(0);
    expect(
      progressPercent({ frame: 1, totalFrames: 3, stage: "rendering" })
    ).toBe(33);
    expect(
      progressPercent({ frame: 9, totalFrames: 3, stage: "rendering" })
    ).toBe(100);
    expect(
      progressPercent({ frame: 0, totalFrames: 0, stage: "rendering" })
    ).toBe(0);
    expect(
      progressPercent({ frame: 2, totalFrames: 3, stage: "finishing" })
    ).toBe(100);
  });

  test("label names the stage", () => {
    expect(progressLabel(null)).toBe("Preparing the export");
    expect(
      progressLabel({ frame: 4, totalFrames: 90, stage: "rendering" })
    ).toBe("Rendering frame 4 of 90");
    expect(
      progressLabel({ frame: 90, totalFrames: 90, stage: "finishing" })
    ).toBe("Finishing the file");
  });
});
