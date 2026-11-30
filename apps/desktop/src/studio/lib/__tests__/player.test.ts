import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createCursorSampler } from "@/studio/lib/cursor";
import { type PlayerMedia, VideoPlayer } from "@/studio/lib/player";
import { createDefaultEdit, type VideoEdit } from "@/studio/types";

// The preview player with the browser replaced by fakes: a manual animation
// frame queue, a manual performance clock and media elements that only
// record what the player asks of them. Nothing runs on a real timer.

const globals = globalThis as Record<string, unknown>;
const SAVED_KEYS = [
  "window",
  "document",
  "performance",
  "requestAnimationFrame",
  "cancelAnimationFrame",
];
const saved: Record<string, unknown> = {};

let now = 0;
let frameQueue = new Map<number, () => void>();
let nextHandle = 1;
let draws: unknown[] = [];
let elements: FakeMedia[] = [];

/** Runs the animation frame callbacks queued so far, like one display frame. */
const runFrame = (): void => {
  const queued = [...frameQueue.values()];
  frameQueue = new Map();
  for (const callback of queued) {
    callback();
  }
};

class FakeMedia extends EventTarget {
  readonly tag: string;
  preload = "";
  playsInline = false;
  disablePictureInPicture = false;
  muted = false;
  volume = 1;
  playbackRate = 1;
  paused = true;
  seeking = false;
  readyState = 4;
  duration = Number.NaN;
  videoWidth = 1920;
  videoHeight = 1080;
  error: { code: number } | null = null;
  seeks: number[] = [];
  removed = false;
  attributes = new Map<string, string>();
  style: Record<string, string> = {};
  src = "";
  private time = 0;

  constructor(tag: string) {
    super();
    this.tag = tag;
  }

  get currentTime(): number {
    return this.time;
  }

  set currentTime(value: number) {
    this.time = value;
    this.seeks.push(value);
  }

  /** Moves the media clock without counting it as a seek by the player. */
  drift(value: number): void {
    this.time = value;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  play(): Promise<void> {
    this.paused = false;
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
  }

  load(): void {
    // Nothing to load in the fake.
  }

  remove(): void {
    this.removed = true;
  }
}

const noop = (): undefined => undefined;

/** A 2D context that records drawn images and accepts every other call. */
const makeContext = (): unknown =>
  new Proxy(
    {
      drawImage: (image: unknown) => {
        draws.push(image);
      },
      measureText: () => ({ width: 10 }),
      createLinearGradient: () => ({ addColorStop: noop }),
      createRadialGradient: () => ({ addColorStop: noop }),
      createPattern: () => ({ setTransform: noop }),
    } as Record<string | symbol, unknown>,
    {
      get: (object, key) => (key in object ? object[key] : noop),
      set: (object, key, value) => {
        object[key] = value;
        return true;
      },
    }
  );

// One context per canvas: the compositor caches layers per context.
const makeCanvas = () => {
  const context = makeContext();
  return {
    width: 0,
    height: 0,
    style: {} as Record<string, string>,
    getContext: () => context,
  };
};

beforeEach(() => {
  for (const key of SAVED_KEYS) {
    saved[key] = globals[key];
  }
  now = 0;
  frameQueue = new Map();
  nextHandle = 1;
  draws = [];
  elements = [];
  globals.window = { devicePixelRatio: 2 };
  globals.performance = { now: () => now };
  globals.requestAnimationFrame = (callback: () => void) => {
    const handle = nextHandle++;
    frameQueue.set(handle, callback);
    return handle;
  };
  globals.cancelAnimationFrame = (handle: number) => {
    frameQueue.delete(handle);
  };
  globals.document = {
    createElement: (tag: string) => {
      if (tag === "canvas") {
        return makeCanvas();
      }
      const element = new FakeMedia(tag);
      elements.push(element);
      return element;
    },
  };
});

afterEach(() => {
  for (const key of SAVED_KEYS) {
    globals[key] = saved[key];
  }
});

/** Clip a: source 0 to 1000 ms at 1x. Clip b: source 2000 to 3000 ms at 2x. */
const makeEdit = (): VideoEdit => {
  const edit = createDefaultEdit(4000);
  edit.clips = [
    { id: "a", sourceStart: 0, sourceEnd: 1000, speed: 1 },
    { id: "b", sourceStart: 2000, sourceEnd: 3000, speed: 2 },
  ];
  return edit;
};

const media = (overrides: Partial<PlayerMedia> = {}): PlayerMedia => ({
  display: {
    path: "display.mp4",
    width: 1920,
    height: 1080,
    fps: 60,
    durationMs: 4000,
    offsetMs: 0,
  },
  displayUrl: "asset://display.mp4",
  camera: {
    path: "camera.mp4",
    width: 640,
    height: 480,
    fps: 30,
    durationMs: 1000,
    offsetMs: 500,
  },
  cameraUrl: "asset://camera.mp4",
  microphone: { path: "mic.m4a", durationMs: 4000, offsetMs: 0 },
  microphoneUrl: "asset://mic.m4a",
  ...overrides,
});

const host = { appendChild: noop };

interface Setup {
  player: VideoPlayer;
  display: FakeMedia;
  camera: FakeMedia;
  mic: FakeMedia;
  canvas: ReturnType<typeof makeCanvas>;
  events: string[];
}

const setup = (
  overrides: Partial<PlayerMedia> = {},
  edit: VideoEdit = makeEdit()
): Setup => {
  const canvas = makeCanvas();
  const events: string[] = [];
  const player = new VideoPlayer(
    canvas as unknown as HTMLCanvasElement,
    host as unknown as HTMLElement,
    media(overrides),
    edit,
    createCursorSampler(null, 4000),
    {
      onTime: (ms) => events.push(`time ${ms}`),
      onEnded: () => events.push("ended"),
      onError: (message) => events.push(`error ${message}`),
      onReady: () => events.push("ready"),
    }
  );
  const [display, camera, mic] = elements;
  if (camera) {
    camera.duration = 1;
  }
  return { player, display, camera, mic, canvas, events };
};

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
    expect(frameQueue.size).toBe(1);
  });

  test("the camera is painted only inside its own span", () => {
    const { player, display, camera, canvas } = setup();
    player.resize(960, 540);
    expect(canvas.width).toBeGreaterThan(1);
    const paintAt = (outputMs: number): boolean => {
      player.seek(outputMs);
      display.dispatchEvent(new Event("seeked"));
      draws = [];
      runFrame();
      return draws.includes(camera);
    };
    expect(paintAt(200)).toBe(false);
    expect(paintAt(700)).toBe(true);
    // Output 1100 ms is source 2200 ms: the camera ended at 1500 ms.
    expect(paintAt(1100)).toBe(false);
    expect(draws.includes(display)).toBe(true);
  });

  test("a display that has no frame yet is not painted", () => {
    const { player, display, canvas } = setup();
    player.resize(960, 540);
    display.readyState = 1;
    draws = [];
    runFrame();
    expect(canvas.width).toBeGreaterThan(1);
    expect(draws.includes(display)).toBe(false);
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
    now = 400;
    runFrame();
    expect(display.currentTime).toBeCloseTo(0.4, 9);
    expect(display.playbackRate).toBe(1);
    expect(display.paused).toBe(false);
    // Into clip b: output 1200 ms is source 2400 ms at 2x.
    now = 1200;
    runFrame();
    expect(display.currentTime).toBeCloseTo(2.4, 9);
    expect(display.playbackRate).toBe(2);
    expect(events).toEqual(["time 400", "time 1200"]);
  });

  test("a small drift bends the rate and a large one seeks", () => {
    const { player, display } = setup();
    player.play();
    now = 100;
    runFrame();
    const seeksAfterEntry = display.seeks.length;
    // 50 ms ahead: slow down by 10 percent at most, no seek.
    display.drift(0.25);
    now = 200;
    runFrame();
    expect(display.seeks.length).toBe(seeksAfterEntry);
    expect(display.playbackRate).toBeCloseTo(0.9, 9);
    // 30 ms behind: speed up by 6 percent.
    display.drift(0.27);
    now = 300;
    runFrame();
    expect(display.playbackRate).toBeCloseTo(1.06, 9);
    // Within 10 ms: back to the clip's own speed.
    display.drift(0.405);
    now = 400;
    runFrame();
    expect(display.playbackRate).toBe(1);
    // 200 ms behind: seek.
    display.drift(0.3);
    now = 500;
    runFrame();
    expect(display.seeks.length).toBe(seeksAfterEntry + 1);
    expect(display.currentTime).toBeCloseTo(0.5, 9);
  });

  test("a track outside its span is paused, not seeked", () => {
    const { player, camera } = setup();
    player.play();
    now = 200;
    runFrame();
    expect(camera.paused).toBe(true);
    expect(camera.seeks).toEqual([]);
    now = 700;
    runFrame();
    expect(camera.paused).toBe(false);
    // Past its one second the camera stops again.
    now = 1100;
    runFrame();
    expect(camera.paused).toBe(true);
  });

  test("stops at the end, reports it once and leaves the playhead there", () => {
    const { player, display, mic, events } = setup();
    player.play();
    now = 5000;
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
    now = 10_000;
    player.play();
    now = 10_100;
    runFrame();
    expect(player.currentTime).toBe(100);
  });

  test("pause stops the clock and the media", () => {
    const { player, display } = setup();
    player.play();
    now = 300;
    runFrame();
    player.pause();
    expect(player.isPlaying).toBe(false);
    expect(display.paused).toBe(true);
    now = 900;
    runFrame();
    expect(player.currentTime).toBe(300);
  });

  test("a seek while playing continues from there", () => {
    const { player, display } = setup();
    player.play();
    now = 100;
    runFrame();
    player.seek(1000);
    now = 300;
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

  test("an imported video with sound plays it at the system gain", () => {
    const edit = makeEdit();
    edit.audio.systemGain = 0.25;
    const { display } = setup(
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
    expect(display.muted).toBe(false);
    expect(display.volume).toBe(0.25);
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
    expect(frameQueue.size).toBe(0);
    for (const element of elements) {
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
    expect(elements.map((element) => element.tag)).toEqual(["video"]);
  });
});
