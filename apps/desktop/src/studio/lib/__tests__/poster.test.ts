import { describe, expect, test } from "bun:test";
import { buildImportedProject } from "@/studio/lib/import-video";
import type { RecordingResult } from "@/studio/lib/native";
import { posterPlan } from "@/studio/lib/poster";
import type { StudioProject } from "@/studio/types";

const result = (
  patch: Partial<RecordingResult["display"]> = {}
): RecordingResult => ({
  projectId: "p1",
  projectDir: "/rec/p1",
  display: {
    path: "display.mp4",
    width: 1920,
    height: 1080,
    fps: 30,
    durationMs: 10_000,
    offsetMs: 0,
    ...patch,
  },
  cursorPath: "cursor.json",
  capture: {
    mode: "screen",
    rect: { x: 0, y: 0, width: 1920, height: 1080 },
    scaleFactor: 1,
  },
});

const NOW = new Date(Date.UTC(2026, 10, 30));

const projectStartingAt = (
  sourceStart: number,
  display: Partial<RecordingResult["display"]> = {}
): StudioProject => {
  const project = buildImportedProject(result(display), "P", NOW);
  const [first] = project.edit.clips;
  if (!first) {
    throw new Error("fixture has no clip");
  }
  return {
    ...project,
    edit: {
      ...project.edit,
      clips: [{ ...first, sourceStart }, ...project.edit.clips.slice(1)],
    },
  };
};

describe("posterPlan", () => {
  test("seeks a little after the first kept frame", () => {
    const plan = posterPlan(projectStartingAt(2000), {
      durationMs: 10_000,
      width: 1920,
      height: 1080,
    });
    expect(plan?.seekMs).toBe(2150);
  });

  test("takes the track offset off, never below zero", () => {
    const shifted = projectStartingAt(2000, { offsetMs: 500 });
    expect(
      posterPlan(shifted, { durationMs: 10_000, width: 1920, height: 1080 })
        ?.seekMs
    ).toBe(1650);
    const early = projectStartingAt(100, { offsetMs: 500 });
    expect(
      posterPlan(early, { durationMs: 10_000, width: 1920, height: 1080 })
        ?.seekMs
    ).toBe(150);
  });

  test("never seeks past the end of a short file", () => {
    const plan = posterPlan(projectStartingAt(0), {
      durationMs: 100,
      width: 1920,
      height: 1080,
    });
    expect(plan?.seekMs).toBe(50);
  });

  test("falls back to the project length when the video reports none", () => {
    const plan = posterPlan(projectStartingAt(9990), {
      durationMs: Number.NaN,
      width: 1920,
      height: 1080,
    });
    expect(plan?.seekMs).toBe(9950);
  });

  test("scales down to 640 px wide and keeps the aspect ratio", () => {
    const plan = posterPlan(projectStartingAt(0), {
      durationMs: 10_000,
      width: 2560,
      height: 1600,
    });
    expect(plan).toMatchObject({ width: 640, height: 400 });
  });

  test("never scales a small video up and uses the project size as fallback", () => {
    const small = posterPlan(projectStartingAt(0), {
      durationMs: 10_000,
      width: 320,
      height: 240,
    });
    expect(small).toMatchObject({ width: 320, height: 240 });
    const unknown = posterPlan(projectStartingAt(0), {
      durationMs: 10_000,
      width: 0,
      height: 0,
    });
    expect(unknown).toMatchObject({ width: 640, height: 360 });
  });

  test("is null when there is no picture size anywhere", () => {
    const plan = posterPlan(projectStartingAt(0, { width: 0, height: 0 }), {
      durationMs: 10_000,
      width: 0,
      height: 0,
    });
    expect(plan).toBeNull();
  });

  test("is null for a blank project, which has no recording", () => {
    const blank: StudioProject = { ...projectStartingAt(0), sources: {} };
    const plan = posterPlan(blank, {
      durationMs: 10_000,
      width: 1920,
      height: 1080,
    });
    expect(plan).toBeNull();
  });
});
