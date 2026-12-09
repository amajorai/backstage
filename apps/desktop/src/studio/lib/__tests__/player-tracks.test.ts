import { describe, expect, test } from "bun:test";
import {
  displayPictures,
  fake,
  installFakeBrowser,
  makeEdit,
  runFrame,
  setup,
} from "@/studio/lib/__tests__/player-fakes";
import { PRIMARY_MICROPHONE_MEDIA_ID, type VideoEdit } from "@/studio/types";

// The player with sound segments and transitions: what plays where when
// the timeline has detached audio, audio items or a transition.

installFakeBrowser();

describe("player sound", () => {
  test("an imported video with sound plays it at the system gain", () => {
    const edit = makeEdit();
    edit.audio.systemGain = 0.25;
    const { display, player } = setup(
      {
        display: {
          path: "clip.mp4",
          width: 1920,
          height: 1080,
          fps: 30,
          durationMs: 4000,
          offsetMs: 0,
          hasAudio: true,
        },
      },
      edit
    );
    // The picture stays muted; the sound plays from an <audio> of the same file.
    expect(display.muted).toBe(true);
    const sound = fake.elements.find(
      (element) => element.tag === "audio" && element.src === display.src
    );
    expect(sound?.muted).toBe(false);
    expect(sound?.volume).toBe(0.25);
    player.seek(1250);
    expect(sound?.seeks.at(-1)).toBeCloseTo(2.5, 9);
  });

  test("detached sound plays from its audio item and the clip is silent", () => {
    const edit = makeEdit();
    edit.clips = edit.clips.map((clip) => ({ ...clip, audioDetached: true }));
    edit.tracks = [
      {
        id: "voice",
        kind: "audio",
        items: [
          {
            type: "media",
            id: "item",
            mediaId: PRIMARY_MICROPHONE_MEDIA_ID,
            start: 600,
            sourceStart: 0,
            sourceEnd: 1000,
            speed: 1,
            volume: 0.5,
          },
        ],
      },
    ];
    const { player, mic } = setup({}, edit);
    // Before the item starts nothing plays the microphone.
    player.seek(300);
    expect(mic.muted).toBe(true);
    // 100 ms into the item: microphone time 0.1 s at the item's volume.
    player.seek(700);
    expect(mic.seeks.at(-1)).toBeCloseTo(0.1, 9);
    expect(mic.muted).toBe(false);
    expect(mic.volume).toBe(0.5);
    // A muted track plays nothing.
    const muted = structuredClone(edit);
    muted.tracks = muted.tracks?.map((track) => ({ ...track, muted: true }));
    player.setEdit(muted);
    expect(mic.muted).toBe(true);
  });
});

describe("player transitions", () => {
  const withCrossfade = (): VideoEdit => {
    const edit = makeEdit();
    edit.clips = [
      { id: "a", sourceStart: 0, sourceEnd: 1000, speed: 1 },
      {
        id: "b",
        sourceStart: 2000,
        sourceEnd: 3000,
        speed: 1,
        transitionIn: { type: "crossfade", durationMs: 400 },
      },
    ];
    return edit;
  };

  test("both clips are on screen during a transition, each on its own element", () => {
    const { player, display, canvas } = setup({}, withCrossfade());
    player.resize(960, 540);
    // Output 1000 is the cut: clip a at source 1000, clip b at source 2000.
    player.seek(1000);
    const pictures = displayPictures(display);
    expect(pictures).toHaveLength(2);
    expect(pictures.map((element) => element.seeks.at(-1))).toEqual([1, 2]);
    fake.draws = [];
    runFrame();
    expect(canvas.width).toBeGreaterThan(1);
    expect(fake.draws.includes(pictures[0])).toBe(true);
    expect(fake.draws.includes(pictures[1])).toBe(true);
  });

  test("the next clip is cued on a second element before it is shown", () => {
    const { player, display } = setup();
    player.play();
    fake.now = 600;
    runFrame();
    const second = displayPictures(display)[1];
    // Clip b starts at output 1000: held paused on its first frame.
    expect(second?.paused).toBe(true);
    expect(second?.currentTime).toBeCloseTo(2, 9);
    expect(display.paused).toBe(false);
    fake.now = 1100;
    runFrame();
    expect(second?.paused).toBe(false);
    expect(second?.currentTime).toBeCloseTo(2.2, 9);
  });
});
