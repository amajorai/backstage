import { describe, expect, test } from "bun:test";
import { frameAt } from "@/studio/lib/editing/frame";
import type { SoundSegment } from "@/studio/lib/editing/sound";
import {
  assignLanes,
  fadeEnvelope,
  pictureVoices,
  soundKey,
  soundVoices,
  voicesByMedia,
} from "@/studio/lib/playback-plan";
import {
  type Clip,
  createDefaultEdit,
  PRIMARY_MEDIA_ID,
  PRIMARY_MICROPHONE_MEDIA_ID,
  type VideoEdit,
} from "@/studio/types";

const BOUNDS = { primaryDurationMs: 10_000 };

const clip = (id: string, sourceStart: number, sourceEnd: number): Clip => ({
  id,
  sourceStart,
  sourceEnd,
  speed: 1,
});

/** Two clips cut at output 2000: a (1000-3000), b (5000-8000). */
const twoClips = (transition = true): VideoEdit => {
  const edit = createDefaultEdit(10_000);
  edit.clips = [
    clip("a", 1000, 3000),
    {
      ...clip("b", 5000, 8000),
      transitionIn: transition
        ? { type: "crossfade", durationMs: 1000 }
        : undefined,
    },
  ];
  return edit;
};

const pictures = (edit: VideoEdit, outputMs: number, prerollMs = 0) =>
  pictureVoices(edit, BOUNDS, frameAt(edit, BOUNDS, outputMs), prerollMs);

describe("picture voices", () => {
  test("one clip on screen plays one picture at its source time", () => {
    expect(pictures(twoClips(), 500)).toEqual([
      {
        key: "a",
        mediaId: PRIMARY_MEDIA_ID,
        sourceMs: 1500,
        speed: 1,
        volume: 0,
        running: true,
      },
    ]);
  });

  test("a transition plays both clips past their cut points", () => {
    const voices = pictures(twoClips(), 1750);
    expect(voices.map((voice) => [voice.key, voice.sourceMs])).toEqual([
      ["a", 2750],
      ["b", 4750],
    ]);
    // After the cut, the outgoing clip plays on past its out point.
    expect(
      pictures(twoClips(), 2250).map((voice) => [voice.key, voice.sourceMs])
    ).toEqual([
      ["a", 3250],
      ["b", 5250],
    ]);
  });

  test("while playing, the next clip is prepared on its first frame", () => {
    // Without a transition b shows from the cut at 2000.
    const voices = pictures(twoClips(false), 1600, 600);
    expect(
      voices.map((voice) => [voice.key, voice.sourceMs, voice.running])
    ).toEqual([
      ["a", 2600, true],
      ["b", 5000, false],
    ]);
    // With a transition b shows from 1500, so it is prepared earlier.
    expect(
      pictures(twoClips(), 1000, 600).map((voice) => [
        voice.key,
        voice.sourceMs,
      ])
    ).toEqual([
      ["a", 2000],
      ["b", 4500],
    ]);
    // Too far ahead: nothing prepared.
    expect(pictures(twoClips(false), 1000, 600)).toHaveLength(1);
  });

  test("a freeze frame holds its frame", () => {
    const edit = twoClips(false);
    edit.clips[0] = { ...edit.clips[0], freezeAtMs: 1200 };
    expect(pictures(edit, 500)[0]).toMatchObject({
      sourceMs: 1200,
      running: false,
    });
  });

  test("a hidden main track shows no picture", () => {
    const edit = twoClips();
    edit.mainTrack = { hidden: true };
    expect(pictures(edit, 500, 600)).toEqual([]);
  });
});

const segment = (overrides: Partial<SoundSegment> = {}): SoundSegment => ({
  ownerId: "a",
  mediaId: PRIMARY_MICROPHONE_MEDIA_ID,
  outputStartMs: 1000,
  sourceStartMs: 4000,
  sourceEndMs: 6000,
  speed: 1,
  gain: 1,
  fadeInMs: 0,
  fadeOutMs: 0,
  ...overrides,
});

describe("sound voices", () => {
  test("a segment plays from its output start for its length", () => {
    expect(soundVoices([segment()], 999, 0)).toEqual([]);
    expect(soundVoices([segment()], 1500, 0)).toEqual([
      {
        key: soundKey(segment()),
        mediaId: PRIMARY_MICROPHONE_MEDIA_ID,
        sourceMs: 4500,
        speed: 1,
        volume: 1,
        running: true,
      },
    ]);
    expect(soundVoices([segment()], 3000, 0)).toEqual([]);
  });

  test("speed scales source time and length", () => {
    const fast = segment({ speed: 2 });
    // 2000 ms of source at speed 2 lasts 1000 ms.
    expect(soundVoices([fast], 1500, 0)[0].sourceMs).toBe(5000);
    expect(soundVoices([fast], 2000, 0)).toEqual([]);
  });

  test("volume is the gain through linear fades", () => {
    const faded = segment({ gain: 0.8, fadeInMs: 500, fadeOutMs: 1000 });
    expect(soundVoices([faded], 1250, 0)[0].volume).toBeCloseTo(0.4);
    expect(soundVoices([faded], 2000, 0)[0].volume).toBeCloseTo(0.8);
    expect(soundVoices([faded], 2500, 0)[0].volume).toBeCloseTo(0.4);
  });

  test("a segment about to start is prepared silent on its first sample", () => {
    expect(soundVoices([segment()], 600, 600)).toEqual([
      {
        key: soundKey(segment()),
        mediaId: PRIMARY_MICROPHONE_MEDIA_ID,
        sourceMs: 4000,
        speed: 1,
        volume: 0,
        running: false,
      },
    ]);
    expect(soundVoices([segment()], 300, 600)).toEqual([]);
  });

  test("keys tell segments of one owner apart by media", () => {
    expect(soundKey(segment())).not.toBe(
      soundKey(segment({ mediaId: PRIMARY_MEDIA_ID }))
    );
  });
});

describe("fade envelope", () => {
  test("ramps in and out and never leaves 0..1", () => {
    expect(fadeEnvelope(1000, 0, 0, 500)).toBe(1);
    expect(fadeEnvelope(1000, 200, 0, 50)).toBeCloseTo(0.25);
    expect(fadeEnvelope(1000, 0, 200, 950)).toBeCloseTo(0.25);
    expect(fadeEnvelope(1000, 200, 200, -10)).toBe(0);
    expect(fadeEnvelope(1000, 200, 200, 1010)).toBe(0);
    // Overlapping fades: the lower of the two.
    expect(fadeEnvelope(1000, 1000, 1000, 500)).toBeCloseTo(0.5);
  });
});

describe("lanes", () => {
  test("a voice keeps its lane and a new one takes the lowest free lane", () => {
    const first = assignLanes(new Map(), ["a"]);
    expect([...first]).toEqual([["a", 0]]);
    const both = assignLanes(first, ["b", "a"]);
    expect(both.get("a")).toBe(0);
    expect(both.get("b")).toBe(1);
    // a ends: b stays where it is, c takes the lane a left.
    const next = assignLanes(both, ["b", "c"]);
    expect(next.get("b")).toBe(1);
    expect(next.get("c")).toBe(0);
  });

  test("voices are grouped by media in order", () => {
    const voices = [
      ...soundVoices([segment()], 1500, 0),
      ...soundVoices(
        [segment({ ownerId: "b", mediaId: PRIMARY_MEDIA_ID })],
        1500,
        0
      ),
      ...soundVoices([segment({ ownerId: "c" })], 1500, 0),
    ];
    const groups = voicesByMedia(voices);
    expect([...groups.keys()]).toEqual([
      PRIMARY_MICROPHONE_MEDIA_ID,
      PRIMARY_MEDIA_ID,
    ]);
    expect(
      groups.get(PRIMARY_MICROPHONE_MEDIA_ID)?.map((voice) => voice.key)
    ).toEqual([soundKey(segment()), soundKey(segment({ ownerId: "c" }))]);
  });
});
