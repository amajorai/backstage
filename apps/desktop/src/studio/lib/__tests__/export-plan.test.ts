import { describe, expect, test } from "bun:test";
import {
  buildAudioEditList,
  type ExportSettings,
  frameTimeAt,
  h264CodecCandidates,
  planExport,
} from "@/studio/lib/export-plan";
import {
  createDefaultEdit,
  type RecordingProject,
  type StudioProject,
} from "@/studio/types";

const project = (
  overrides: Partial<RecordingProject> = {}
): RecordingProject => ({
  schemaVersion: 1,
  id: "p",
  name: "Demo",
  createdAt: "2026-11-28T00:00:00Z",
  updatedAt: "2026-11-28T00:00:00Z",
  kind: "recording",
  sources: {
    display: {
      path: "display.mp4",
      width: 2560,
      height: 1440,
      fps: 60,
      durationMs: 10_000,
      offsetMs: 0,
    },
    microphone: { path: "mic.m4a", durationMs: 9000, offsetMs: 500 },
  },
  edit: createDefaultEdit(10_000),
  ...overrides,
});

const settings = (overrides: Partial<ExportSettings> = {}): ExportSettings => ({
  outputPath: "C:/out/demo.mp4",
  format: "mp4",
  height: 1080,
  fps: 60,
  quality: "standard",
  ...overrides,
});

const resolve = (fileName: string): string => `/proj/${fileName}`;

describe("export plan", () => {
  test("size follows the recording's aspect ratio and the frame count the duration", () => {
    const plan = planExport(project(), settings());
    expect(plan).toMatchObject({
      width: 1920,
      height: 1080,
      fps: 60,
      durationMs: 10_000,
      totalFrames: 600,
      videoBitrate: 12_000_000,
    });
  });

  test("high quality and resolution raise the bitrate", () => {
    const plan = planExport(
      project(),
      settings({ height: 2160, fps: 30, quality: "high" })
    );
    expect(plan.videoBitrate).toBe(52_500_000);
    expect(plan.width).toBe(3840);
  });

  test("a GIF is capped at 720p and 30 fps", () => {
    const plan = planExport(
      project(),
      settings({ format: "gif", height: 2160 })
    );
    expect(plan.height).toBe(720);
    expect(plan.fps).toBe(30);
    expect(plan.totalFrames).toBe(300);
  });

  test("cuts and speed shorten the export", () => {
    const edit = createDefaultEdit(10_000);
    edit.clips = [
      { id: "a", sourceStart: 0, sourceEnd: 2000, speed: 1 },
      { id: "b", sourceStart: 6000, sourceEnd: 10_000, speed: 2 },
    ];
    const plan = planExport(project({ edit }), settings({ fps: 30 }));
    expect(plan.durationMs).toBe(4000);
    expect(plan.totalFrames).toBe(120);
    expect(frameTimeAt(edit.clips, 30, 0)?.sourceMs).toBe(0);
    // Frame 90 is at 3 s of output: 1 s into clip b at double speed.
    expect(frameTimeAt(edit.clips, 30, 90)?.sourceMs).toBeCloseTo(8000, 6);
    expect(frameTimeAt([], 30, 0)).toBeNull();
  });
});

describe("H.264 level", () => {
  test("the level fits both the frame size and the frame rate", () => {
    expect(h264CodecCandidates(1280, 720, 30)[0]).toBe("avc1.64001f");
    expect(h264CodecCandidates(1920, 1080, 30)[0]).toBe("avc1.640028");
    expect(h264CodecCandidates(1920, 1080, 60)[0]).toBe("avc1.64002a");
    // 1440p30 fits level 4.2 by rate but not by frame size.
    expect(h264CodecCandidates(2560, 1440, 30)[0]).toBe("avc1.640032");
    expect(h264CodecCandidates(3840, 2160, 30)[0]).toBe("avc1.640033");
    expect(h264CodecCandidates(3840, 2160, 60)[0]).toBe("avc1.640034");
  });

  test("High, Main and Baseline are offered in that order", () => {
    expect(h264CodecCandidates(1920, 1080, 30)).toEqual([
      "avc1.640028",
      "avc1.4d0028",
      "avc1.420028",
    ]);
  });
});

describe("audio edit list", () => {
  test("one piece per clip, moved by the track offset", () => {
    const list = buildAudioEditList(project(), resolve);
    // The microphone starts 500 ms into the recording and lasts 9 s.
    expect(list).toEqual([
      {
        path: "/proj/mic.m4a",
        mediaStartMs: 0,
        mediaEndMs: 9000,
        outputStartMs: 500,
        speed: 1,
        gain: 1,
      },
    ]);
  });

  test("clips cut the audio and speed moves it on the output timeline", () => {
    const edit = createDefaultEdit(10_000);
    edit.clips = [
      { id: "a", sourceStart: 0, sourceEnd: 2000, speed: 1 },
      { id: "b", sourceStart: 6000, sourceEnd: 10_000, speed: 2 },
    ];
    const list = buildAudioEditList(project({ edit }), resolve);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({
      mediaStartMs: 0,
      mediaEndMs: 1500,
      outputStartMs: 500,
    });
    // Clip b starts at 2 s of output; the track ends at source 9.5 s.
    expect(list[1]).toMatchObject({
      mediaStartMs: 5500,
      mediaEndMs: 9000,
      outputStartMs: 2000,
      speed: 2,
    });
  });

  test("muted or silent audio gives no pieces", () => {
    const muted = createDefaultEdit(10_000);
    muted.audio.muted = true;
    expect(buildAudioEditList(project({ edit: muted }), resolve)).toEqual([]);
    const silent = createDefaultEdit(10_000);
    silent.audio.microphoneGain = 0;
    expect(buildAudioEditList(project({ edit: silent }), resolve)).toEqual([]);
  });

  test("an imported video brings its own sound", () => {
    const imported = project();
    imported.sources = {
      display: { ...imported.sources.display, hasAudio: true },
    };
    const list = buildAudioEditList(imported, resolve);
    expect(list).toHaveLength(1);
    expect(list[0].path).toBe("/proj/display.mp4");
  });

  test("a project without a recording still mixes its other audio", () => {
    const { microphone } = project().sources;
    const blank: StudioProject = { ...project(), sources: { microphone } };
    const list = buildAudioEditList(blank, resolve);
    expect(list).toHaveLength(1);
    expect(list[0].path).toBe("/proj/mic.m4a");
  });
});
