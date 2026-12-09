import { describe, expect, test } from "bun:test";
import {
  displayPictures,
  fake,
  installFakeBrowser,
  makeEdit,
  runFrame,
  setup,
} from "@/studio/lib/__tests__/player-fakes";

installFakeBrowser();

describe("player while paused", () => {
  test("a seek puts every track on its own media time", () => {
    const { player, display, camera, mic } = setup();
    // Output 1250 ms is 250 ms into clip b at 2x: source 2500 ms.
    player.seek(1250);
    expect(player.currentTime).toBe(1250);
    expect(display.seeks.at(-1)).toBeCloseTo(2.5, 9);
    expect(mic.seeks.at(-1)).toBeCloseTo(2.5, 9);
    // The camera starts 500 ms into the recording.
    expect(camera.seeks.at(-1)).toBeCloseTo(2, 9);
  });

  test("a seek before the camera starts holds it at its first frame", () => {
    const { player, camera } = setup();
    player.seek(900);
    player.seek(200);
    expect(camera.currentTime).toBe(0);
  });

  test("a seek is clamped to the output duration", () => {
    const { player } = setup();
    expect(player.duration).toBe(1500);
    player.seek(99_000);
    expect(player.currentTime).toBe(1500);
    player.seek(-50);
    expect(player.currentTime).toBe(0);
  });

  test("repaints are coalesced into one animation frame", () => {
    const { player, display } = setup();
    player.seek(100);
    display.dispatchEvent(new Event("seeked"));
    player.seek(300);
    display.dispatchEvent(new Event("seeked"));
    expect(fake.frameQueue.size).toBe(1);
  });

  test("the camera is painted only inside its own span", () => {
    const { player, display, camera, canvas } = setup();
    player.resize(960, 540);
    expect(canvas.width).toBeGreaterThan(1);
    const paintAt = (outputMs: number): boolean => {
      player.seek(outputMs);
      display.dispatchEvent(new Event("seeked"));
      fake.draws = [];
      runFrame();
      return fake.draws.includes(camera);
    };
    expect(paintAt(200)).toBe(false);
    expect(paintAt(700)).toBe(true);
    // Output 1100 ms is source 2200 ms: the camera ended at 1500 ms.
    expect(paintAt(1100)).toBe(false);
    expect(fake.draws.includes(display)).toBe(true);
  });

  test("a display that has no frame yet is not painted", () => {
    const { player, display, canvas } = setup();
    player.resize(960, 540);
    display.readyState = 1;
    fake.draws = [];
    runFrame();
    expect(canvas.width).toBeGreaterThan(1);
    expect(fake.draws.includes(display)).toBe(false);
  });
});

describe("player size", () => {
  test("the backing store follows the container and the pixel ratio, never above the output", () => {
    const { player, canvas } = setup();
    expect(player.outputSize).toEqual({ width: 1920, height: 1080 });
    player.resize(480, 400);
    // Fit 0.25 at ratio 2: half the output size; the CSS size is the fit.
    expect(canvas.width).toBe(960);
    expect(canvas.height).toBe(540);
    expect(canvas.style.width).toBe("480px");
    expect(canvas.style.height).toBe("270px");
    player.resize(4000, 4000);
    expect(canvas.width).toBe(1920);
    expect(canvas.height).toBe(1080);
  });

  test("a container of zero size leaves the canvas alone", () => {
    const { player, canvas } = setup();
    player.resize(0, 300);
    expect(canvas.width).toBe(0);
    player.resize(-10, -10);
    expect(canvas.width).toBe(0);
  });
});

describe("player while playing", () => {
  test("follows the clock across clips, with the clip's speed", () => {
    const { player, display, events } = setup();
    player.play();
    expect(player.isPlaying).toBe(true);
    fake.now = 400;
    runFrame();
    expect(display.currentTime).toBeCloseTo(0.4, 9);
    expect(display.playbackRate).toBe(1);
    expect(display.paused).toBe(false);
    // Clip b starts within the preroll: it waits on the second element.
    const next = displayPictures(display)[1];
    expect(next.paused).toBe(true);
    // Into clip b: output 1200 ms is source 2400 ms at 2x.
    fake.now = 1200;
    runFrame();
    expect(next.currentTime).toBeCloseTo(2.4, 9);
    expect(next.playbackRate).toBe(2);
    expect(next.paused).toBe(false);
    expect(display.paused).toBe(true);
    expect(events).toEqual(["time 400", "time 1200"]);
  });

  test("a small drift bends the rate and a large one seeks", () => {
    const { player, display } = setup();
    player.play();
    fake.now = 100;
    runFrame();
    const seeksAfterEntry = display.seeks.length;
    // 50 ms ahead: slow down by 10 percent at most, no seek.
    display.drift(0.25);
    fake.now = 200;
    runFrame();
    expect(display.seeks.length).toBe(seeksAfterEntry);
    expect(display.playbackRate).toBeCloseTo(0.9, 9);
    // 30 ms behind: speed up by 6 percent.
    display.drift(0.27);
    fake.now = 300;
    runFrame();
    expect(display.playbackRate).toBeCloseTo(1.06, 9);
    // Within 10 ms: back to the clip's own speed.
    display.drift(0.405);
    fake.now = 400;
    runFrame();
    expect(display.playbackRate).toBe(1);
    // 200 ms behind: seek.
    display.drift(0.3);
    fake.now = 500;
    runFrame();
    expect(display.seeks.length).toBe(seeksAfterEntry + 1);
    expect(display.currentTime).toBeCloseTo(0.5, 9);
  });

  test("a track outside its span is paused, not seeked", () => {
    const { player, camera } = setup();
    player.play();
    fake.now = 200;
    runFrame();
    expect(camera.paused).toBe(true);
    expect(camera.seeks).toEqual([]);
    fake.now = 700;
    runFrame();
    expect(camera.paused).toBe(false);
    // Past its one second the camera stops again.
    fake.now = 1100;
    runFrame();
    expect(camera.paused).toBe(true);
  });

  test("stops at the end, reports it once and leaves the playhead there", () => {
    const { player, display, mic, events } = setup();
    player.play();
    fake.now = 5000;
    runFrame();
    expect(player.isPlaying).toBe(false);
    expect(player.currentTime).toBe(1500);
    expect(display.paused).toBe(true);
    expect(mic.paused).toBe(true);
    expect(events).toEqual(["time 1500", "ended"]);
    runFrame();
    expect(events.filter((event) => event === "ended")).toHaveLength(1);
  });

  test("play at the end starts over from the beginning", () => {
    const { player } = setup();
    player.seek(1500);
    fake.now = 10_000;
    player.play();
    fake.now = 10_100;
    runFrame();
    expect(player.currentTime).toBe(100);
  });

  test("pause stops the clock and the media", () => {
    const { player, display } = setup();
    player.play();
    fake.now = 300;
    runFrame();
    player.pause();
    expect(player.isPlaying).toBe(false);
    expect(display.paused).toBe(true);
    fake.now = 900;
    runFrame();
    expect(player.currentTime).toBe(300);
  });

  test("a seek while playing continues from there", () => {
    const { player, display } = setup();
    player.play();
    fake.now = 100;
    runFrame();
    player.seek(1000);
    fake.now = 300;
    runFrame();
    // 200 ms after the seek: output 1200, source 2400.
    expect(player.currentTime).toBe(1200);
    expect(display.currentTime).toBeCloseTo(2.4, 9);
  });
});

describe("player edits and audio", () => {
  test("a shorter edit pulls the playhead back inside", () => {
    const { player } = setup();
    player.seek(1400);
    const shorter = makeEdit();
    shorter.clips = [{ id: "a", sourceStart: 0, sourceEnd: 800, speed: 1 }];
    player.setEdit(shorter);
    expect(player.duration).toBe(800);
    expect(player.currentTime).toBe(800);
  });

  test("volumes follow the gains, clamped to 0 to 1, and mute silences all", () => {
    const edit = makeEdit();
    edit.audio.microphoneGain = 3;
    edit.audio.systemGain = 0.5;
    const { player, display, camera, mic } = setup({}, edit);
    expect(mic.volume).toBe(1);
    expect(mic.muted).toBe(false);
    expect(camera.muted).toBe(true);
    // A screen recording without its own sound stays muted.
    expect(display.muted).toBe(true);
    const muted = makeEdit();
    muted.audio.muted = true;
    player.setEdit(muted);
    expect(mic.muted).toBe(true);
  });
});

describe("player lifecycle", () => {
  test("load and error events reach the callbacks with a readable message", () => {
    const { display, events } = setup();
    display.dispatchEvent(new Event("loadeddata"));
    display.error = { code: 4 };
    display.dispatchEvent(new Event("error"));
    display.error = { code: 3 };
    display.dispatchEvent(new Event("error"));
    expect(events).toEqual([
      "ready",
      "error This video format cannot be played here.",
      "error The video file is damaged and could not be decoded.",
    ]);
  });

  test("destroy releases every element and ignores later calls", () => {
    const { player, display, events } = setup();
    player.play();
    player.destroy();
    expect(fake.frameQueue.size).toBe(0);
    for (const element of fake.elements) {
      expect(element.removed).toBe(true);
      expect(element.src).toBe("");
      expect(element.paused).toBe(true);
    }
    display.dispatchEvent(new Event("loadeddata"));
    player.play();
    expect(player.isPlaying).toBe(false);
    expect(events).toEqual([]);
  });

  test("tracks without a URL are not created", () => {
    setup({ cameraUrl: null, microphoneUrl: null });
    expect(fake.elements.map((element) => element.tag)).toEqual(["video"]);
  });
});
