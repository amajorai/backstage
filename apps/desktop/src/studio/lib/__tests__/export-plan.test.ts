import { describe, expect, test } from "bun:test";
import {
  buildAudioEditList,
  type ExportSettings,
  h264CodecCandidates,
  planExport,
} from "@/studio/lib/export-plan";
import {
  createDefaultEdit,
  PRIMARY_MICROPHONE_MEDIA_ID,
  type RecordingProject,
  type StudioProject,
  type VideoEdit,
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

  test("a very wide or very tall recording is made smaller until it fits", () => {
    const shaped = (width: number, height: number): RecordingProject => {
      const recording = project();
      recording.sources = {
        display: { ...recording.sources.display, width, height },
      };
      return recording;
    };
    // 8 to 1: at 1080p that would be 8640 pixels wide.
    expect(planExport(shaped(7680, 960), settings())).toMatchObject({
      width: 8192,
      height: 1024,
    });
    expect(planExport(shaped(960, 7680), settings())).toMatchObject({
      width: 1024,
      height: 8192,
    });
    // What fits keeps the size that was chosen.
    expect(planExport(shaped(7200, 960), settings())).toMatchObject({
      width: 8100,
      height: 1080,
    });
    // A strip never gets thinner than the export takes.
    expect(planExport(shaped(8192, 4), settings())).toMatchObject({
      width: 8192,
      height: 16,
    });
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

describe("audio edit list of the timeline", () => {
  /** The microphone placed on an audio track, the clips' own sound detached. */
  const detached = (
    item: Partial<{ start: number; sourceStart: number; sourceEnd: number }>,
    extra: { fadeInMs?: number; muted?: boolean } = {}
  ): VideoEdit => {
    const edit = createDefaultEdit(10_000);
    edit.clips = edit.clips.map((clip) => ({ ...clip, audioDetached: true }));
    edit.tracks = [
      {
        id: "sound",
        kind: "audio",
        muted: extra.muted,
        items: [
          {
            type: "media",
            id: "voice",
            mediaId: PRIMARY_MICROPHONE_MEDIA_ID,
            start: item.start ?? 0,
            sourceStart: item.sourceStart ?? 0,
            sourceEnd: item.sourceEnd ?? 1000,
            speed: 1,
            fadeInMs: extra.fadeInMs,
          },
        ],
      },
    ];
    return edit;
  };

  test("a transition plays both clips on over the cut, fading across it", () => {
    const edit = createDefaultEdit(10_000);
    edit.clips = [
      { id: "a", sourceStart: 0, sourceEnd: 2000, speed: 1 },
      {
        id: "b",
        sourceStart: 4000,
        sourceEnd: 6000,
        speed: 1,
        transitionIn: { type: "crossfade", durationMs: 400 },
      },
    ];
    const list = buildAudioEditList(project({ edit }), resolve);
    // Clip a plays 200 ms past its end and fades out over the whole window.
    expect(list[0]).toEqual({
      path: "/proj/mic.m4a",
      mediaStartMs: 0,
      mediaEndMs: 1700,
      outputStartMs: 500,
      speed: 1,
      gain: 1,
      fadeOutMs: 400,
    });
    // Clip b starts 200 ms early, at output 1800, and fades in.
    expect(list[1]).toEqual({
      path: "/proj/mic.m4a",
      mediaStartMs: 3300,
      mediaEndMs: 5500,
      outputStartMs: 1800,
      speed: 1,
      gain: 1,
      fadeInMs: 400,
    });
  });

  test("detached sound plays where its item sits, and the clip is silent", () => {
    const edit = detached({ start: 3000, sourceStart: 1000, sourceEnd: 3000 });
    const list = buildAudioEditList(project({ edit }), resolve);
    expect(list).toEqual([
      {
        path: "/proj/mic.m4a",
        mediaStartMs: 500,
        mediaEndMs: 2500,
        outputStartMs: 3000,
        speed: 1,
        gain: 1,
      },
    ]);
  });

  test("a muted track gives no pieces", () => {
    const edit = detached({ start: 3000 }, { muted: true });
    expect(buildAudioEditList(project({ edit }), resolve)).toEqual([]);
  });

  test("a fade loses the part the file does not cover", () => {
    // The microphone starts 500 ms in: the 800 ms fade keeps its last 300 ms.
    const edit = detached({ sourceEnd: 2000 }, { fadeInMs: 800 });
    const [piece] = buildAudioEditList(project({ edit }), resolve);
    expect(piece).toMatchObject({
      mediaStartMs: 0,
      outputStartMs: 500,
      fadeInMs: 300,
    });
  });
});
