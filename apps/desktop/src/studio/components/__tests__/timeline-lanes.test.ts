import { describe, expect, test } from "bun:test";
import {
  AUDIO_TRACK_HEIGHT_PX,
  CLIP_TRACK_HEIGHT_PX,
  ITEM_TRACK_HEIGHT_PX,
} from "@/studio/components/timeline-geometry";
import { laneTop, timelineLanes } from "@/studio/components/timeline-lanes";
import { DEFAULT_TEXT_STYLE, type Track, type TrackItem } from "@/studio/types";

const text = (id: string): TrackItem => ({
  type: "text",
  id,
  start: 0,
  durationMs: 1000,
  text: { ...DEFAULT_TEXT_STYLE, content: id },
});

const picture = (id: string): TrackItem => ({
  type: "media",
  id,
  mediaId: "m1",
  start: 0,
  sourceStart: 0,
  sourceEnd: 1000,
  speed: 1,
});

const track = (
  id: string,
  kind: Track["kind"],
  items: TrackItem[],
  flags: Partial<Track> = {}
): Track => ({ id, kind, items, ...flags });

describe("timeline lanes", () => {
  test("a recording alone: video, zoom and its audio, top to bottom", () => {
    const lanes = timelineLanes({ zoomEnabled: true, hasSound: true });
    expect(lanes.map((lane) => [lane.kind, lane.label])).toEqual([
      ["video", "Video"],
      ["zoom", "Zoom"],
      ["sound", "Audio"],
    ]);
    expect(lanes[0].switches).toEqual(["hide", "lock"]);
    expect(lanes[1].switches).toEqual(["hide", "lock"]);
    expect(lanes[2].switches).toEqual(["mute", "lock"]);
    expect(
      lanes.every((lane) => !(lane.hidden || lane.muted || lane.locked))
    ).toBe(true);
  });

  test("without a sound source there is no audio lane", () => {
    const lanes = timelineLanes({ zoomEnabled: true, hasSound: false });
    expect(lanes.map((lane) => lane.kind)).toEqual(["video", "zoom"]);
  });

  test("overlay lanes go above the video, the top of the stack first", () => {
    const lanes = timelineLanes({
      tracks: [
        track("low", "overlay", [text("a")]),
        track("pics", "overlay", [picture("p")]),
        track("high", "overlay", [text("b")]),
      ],
      zoomEnabled: true,
      hasSound: true,
    });
    expect(lanes.map((lane) => lane.label)).toEqual([
      "Titles 1",
      "Overlay",
      "Titles 2",
      "Video",
      "Zoom",
      "Audio",
    ]);
    expect(lanes[0].trackId).toBe("high");
    expect(lanes[1].trackId).toBe("pics");
    // A title lane has no sound to mute; a picture lane can hold a video.
    expect(lanes[0].switches).toEqual(["hide", "lock"]);
    expect(lanes[1].switches).toEqual(["hide", "mute", "lock"]);
    expect(lanes[0].height).toBe(ITEM_TRACK_HEIGHT_PX);
  });

  test("audio tracks go under the recording's audio, numbered with it", () => {
    const lanes = timelineLanes({
      tracks: [
        track("music", "audio", [picture("m")]),
        track("voice", "audio", [picture("v")], { muted: true, locked: true }),
      ],
      zoomEnabled: true,
      hasSound: true,
    });
    expect(lanes.slice(2).map((lane) => [lane.label, lane.trackId])).toEqual([
      ["Audio 1", null],
      ["Audio 2", "music"],
      ["Audio 3", "voice"],
    ]);
    expect(lanes[4].muted).toBe(true);
    expect(lanes[4].locked).toBe(true);
    expect(lanes[4].height).toBe(AUDIO_TRACK_HEIGHT_PX);
  });

  test("the switches show the main track's flags and the zoom setting", () => {
    const lanes = timelineLanes({
      mainTrack: {
        hidden: true,
        locked: true,
        muted: true,
        audioLocked: true,
        zoomsLocked: true,
      },
      zoomEnabled: false,
      hasSound: true,
    });
    const [video, zoom, sound] = lanes;
    expect([video.hidden, video.locked]).toEqual([true, true]);
    expect([zoom.hidden, zoom.locked]).toEqual([true, true]);
    expect([sound.muted, sound.locked]).toEqual([true, true]);
    // The video lock does not lock the audio, and back.
    const videoOnly = timelineLanes({
      mainTrack: { locked: true },
      zoomEnabled: true,
      hasSound: true,
    });
    expect(videoOnly[2].locked).toBe(false);
    expect(videoOnly[1].locked).toBe(false);
  });

  test("laneTop adds up the lanes above", () => {
    const lanes = timelineLanes({
      tracks: [track("t", "overlay", [text("a")])],
      zoomEnabled: true,
      hasSound: true,
    });
    expect(laneTop(lanes, "overlay")).toBe(0);
    expect(laneTop(lanes, "video")).toBe(ITEM_TRACK_HEIGHT_PX);
    expect(laneTop(lanes, "zoom")).toBe(
      ITEM_TRACK_HEIGHT_PX + CLIP_TRACK_HEIGHT_PX
    );
  });
});
