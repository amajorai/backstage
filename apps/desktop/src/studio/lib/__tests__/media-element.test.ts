import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  FakeVideo,
  installFakeVideos,
} from "@/studio/lib/__tests__/fake-video";
import {
  createVideoElement,
  loadImage,
  loadVideo,
  MEDIA_LOAD_TIMEOUT_MS,
  releaseVideo,
  SEEK_TIMEOUT_MS,
  seekVideo,
  waitForEvent,
} from "@/studio/lib/media-element";

const globals = globalThis as Record<string, unknown>;
const SAVED_KEYS = ["document", "Image", "setTimeout", "clearTimeout"];
const saved: Record<string, unknown> = {};

beforeEach(() => {
  for (const key of SAVED_KEYS) {
    saved[key] = globals[key];
  }
});

afterEach(() => {
  for (const key of SAVED_KEYS) {
    globals[key] = saved[key];
  }
});

/** Timers that only run when the test says so. */
const manualTimers = () => {
  const timers: { run: () => void; delay: number; cleared: boolean }[] = [];
  globals.setTimeout = (run: () => void, delay: number) => {
    timers.push({ run, delay, cleared: false });
    return timers.length;
  };
  globals.clearTimeout = (id: number) => {
    const timer = timers[id - 1];
    if (timer) {
      timer.cleared = true;
    }
  };
  return timers;
};

const asVideo = (video: FakeVideo): HTMLVideoElement =>
  video as unknown as HTMLVideoElement;

describe("waitForEvent", () => {
  test("resolves on the event and clears its timer", async () => {
    const timers = manualTimers();
    const target = new EventTarget();
    const waiting = waitForEvent(target, "ready", "Loading", 500);
    target.dispatchEvent(new Event("ready"));
    await waiting;
    expect(timers).toHaveLength(1);
    expect(timers[0]?.delay).toBe(500);
    expect(timers[0]?.cleared).toBe(true);
  });

  test("a step name reads as '<step> failed' and '<step> timed out'", async () => {
    const timers = manualTimers();
    const failing = new EventTarget();
    const failed = waitForEvent(failing, "ready", "Loading the file", 500);
    failing.dispatchEvent(new Event("error"));
    await expect(failed).rejects.toThrow("Loading the file failed");

    const slow = waitForEvent(
      new EventTarget(),
      "ready",
      "Loading the file",
      9
    );
    timers.at(-1)?.run();
    await expect(slow).rejects.toThrow("Loading the file timed out");
  });

  test("custom wording is used as given", async () => {
    const timers = manualTimers();
    const errors = { failed: "Cannot read it", timedOut: "Took too long" };
    const failing = new EventTarget();
    const failed = waitForEvent(failing, "ready", errors, 500);
    failing.dispatchEvent(new Event("error"));
    await expect(failed).rejects.toThrow("Cannot read it");

    const slow = waitForEvent(new EventTarget(), "ready", errors, 500);
    timers.at(-1)?.run();
    await expect(slow).rejects.toThrow("Took too long");
  });

  test("stops listening once settled", async () => {
    manualTimers();
    const target = new EventTarget();
    const waiting = waitForEvent(target, "ready", "Loading", 500);
    target.dispatchEvent(new Event("ready"));
    await waiting;
    // A later error must not reject anything or throw.
    target.dispatchEvent(new Event("error"));
  });
});

describe("video elements", () => {
  test("a new video is muted, preloads and is in CORS mode", () => {
    const videos = installFakeVideos();
    createVideoElement();
    expect(videos[0]).toMatchObject({
      crossOrigin: "anonymous",
      muted: true,
      preload: "auto",
      playsInline: true,
    });
  });

  test("loadVideo sets the source and waits for the first frame", async () => {
    const timers = manualTimers();
    const video = new FakeVideo();
    await loadVideo(asVideo(video), "asset://a.mp4", "Loading");
    expect(video.src).toBe("asset://a.mp4");
    expect(timers[0]?.delay).toBe(MEDIA_LOAD_TIMEOUT_MS);
  });

  test("loadVideo reports a file that does not load", async () => {
    manualTimers();
    const video = new FakeVideo();
    video.failLoad = true;
    await expect(
      loadVideo(asVideo(video), "asset://bad.mp4", "Loading the recording")
    ).rejects.toThrow("Loading the recording failed");
  });

  test("seekVideo sets the time and waits until it is shown", async () => {
    const timers = manualTimers();
    const video = new FakeVideo();
    await seekVideo(asVideo(video), 1.25, "Seeking", 3000);
    expect(video.seeks).toEqual([1.25]);
    expect(timers[0]?.delay).toBe(3000);
    await seekVideo(asVideo(video), 2, "Seeking");
    expect(timers[1]?.delay).toBe(SEEK_TIMEOUT_MS);
  });

  test("releaseVideo stops the video and frees its source", () => {
    const video = new FakeVideo();
    video.src = "asset://a.mp4";
    releaseVideo(asVideo(video));
    expect(video.paused).toBe(true);
    expect(video.released).toBe(true);
    expect(video.src).toBe("");
    expect(video.loads).toBe(1);
  });
});

describe("loadImage", () => {
  class FakeImage extends EventTarget {
    crossOrigin = "";
    private source = "";

    get src(): string {
      return this.source;
    }

    set src(value: string) {
      this.source = value;
      queueMicrotask(() => this.dispatchEvent(new Event("load")));
    }
  }

  test("resolves with the loaded image in CORS mode", async () => {
    manualTimers();
    globals.Image = FakeImage;
    const image = (await loadImage(
      "asset://bg.png",
      "Loading the background image"
    )) as unknown as FakeImage;
    expect(image).toBeInstanceOf(FakeImage);
    expect(image.crossOrigin).toBe("anonymous");
    expect(image.src).toBe("asset://bg.png");
  });
});
