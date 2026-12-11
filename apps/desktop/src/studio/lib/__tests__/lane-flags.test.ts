import { describe, expect, test } from "bun:test";
import { frameAt, timelineDuration } from "@/studio/lib/editing/frame";
import { buildAudioEditList, planExport } from "@/studio/lib/export-plan";
import { DEFAULT_TITLE_LOOK } from "@/studio/presets/built-in-titles";
import { titleFromStyle } from "@/studio/presets/title-style";
import {
  createDefaultEdit,
  type RecordingProject,
  type VideoEdit,
} from "@/studio/types";

// The lane switches reach the preview and the export: both draw `frameAt`,
// play `soundSegments` (the export through `buildAudioEditList`) and run for
// `timelineDuration`.

const BOUNDS = { primaryDurationMs: 4000 };

const editWithTitle = (): VideoEdit => {
  const edit = createDefaultEdit(4000);
  edit.clips = [
    { id: "a", sourceStart: 0, sourceEnd: 2000, speed: 1 },
    { id: "b", sourceStart: 2000, sourceEnd: 4000, speed: 1 },
  ];
  edit.tracks = [
    {
      id: "titles",
      kind: "overlay",
      items: [titleFromStyle(DEFAULT_TITLE_LOOK, "t1", 1000, 4000)],
    },
  ];
  return edit;
};

const project = (edit: VideoEdit): RecordingProject => ({
  schemaVersion: 1,
  id: "p",
  name: "Demo",
  createdAt: "2026-12-11T00:00:00Z",
  updatedAt: "2026-12-11T00:00:00Z",
  kind: "recording",
  sources: {
    display: {
      path: "display.mp4",
      width: 1920,
      height: 1080,
      fps: 30,
      durationMs: 4000,
      offsetMs: 0,
    },
    microphone: { path: "mic.m4a", durationMs: 4000, offsetMs: 0 },
  },
  edit,
});

const resolve = (fileName: string): string => `/proj/${fileName}`;

const frame = (edit: VideoEdit, outputMs: number) =>
  frameAt(edit, BOUNDS, outputMs);

describe("lane switches in the preview and the export", () => {
  test("a title is in the frame while it runs, past the last clip too", () => {
    const edit = editWithTitle();
    expect(frame(edit, 500).overlays).toHaveLength(0);
    expect(frame(edit, 1500).overlays.map((o) => o.item.id)).toEqual(["t1"]);
    // The title ends at 5000, the clips at 4000: the video runs to 5000.
    expect(timelineDuration(edit)).toBe(5000);
    expect(frame(edit, 4500).main).toBeNull();
    expect(frame(edit, 4500).overlays).toHaveLength(1);
    const plan = planExport(project(edit), {
      outputPath: "C:/out/demo.mp4",
      format: "mp4",
      height: 1080,
      fps: 30,
      quality: "standard",
    });
    expect(plan.durationMs).toBe(5000);
    expect(plan.totalFrames).toBe(150);
  });

  test("a hidden title lane draws no title; a hidden video lane no clips", () => {
    const edit = editWithTitle();
    const hiddenTitles: VideoEdit = {
      ...edit,
      tracks: edit.tracks?.map((track) => ({ ...track, hidden: true })),
    };
    expect(frame(hiddenTitles, 1500).overlays).toHaveLength(0);
    expect(frame(hiddenTitles, 1500).main).not.toBeNull();
    const hiddenVideo: VideoEdit = { ...edit, mainTrack: { hidden: true } };
    expect(frame(hiddenVideo, 1500).main).toBeNull();
    expect(frame(hiddenVideo, 1500).overlays).toHaveLength(1);
  });

  test("a locked lane still plays and draws", () => {
    const edit: VideoEdit = {
      ...editWithTitle(),
      mainTrack: { locked: true, audioLocked: true, zoomsLocked: true },
    };
    edit.tracks = edit.tracks?.map((track) => ({ ...track, locked: true }));
    expect(frame(edit, 1500).main).not.toBeNull();
    expect(frame(edit, 1500).overlays).toHaveLength(1);
    expect(buildAudioEditList(project(edit), resolve)).toHaveLength(2);
  });

  test("the muted audio lane leaves the clips' sound out of the export", () => {
    const edit = editWithTitle();
    expect(buildAudioEditList(project(edit), resolve)).toHaveLength(2);
    const muted: VideoEdit = { ...edit, mainTrack: { muted: true } };
    expect(buildAudioEditList(project(muted), resolve)).toEqual([]);
    // The picture stays.
    expect(frame(muted, 500).main).not.toBeNull();
  });

  test("one clip's volume and mute change only that clip's sound", () => {
    const edit = editWithTitle();
    edit.clips = [
      { ...edit.clips[0], volume: 0.5 },
      { ...edit.clips[1], muted: true },
    ];
    const list = buildAudioEditList(project(edit), resolve);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ outputStartMs: 0, gain: 0.5 });
  });
});
