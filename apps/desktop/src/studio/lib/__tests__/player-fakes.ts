import { afterEach, beforeEach } from "bun:test";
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

export class FakeMedia extends EventTarget {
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

/** The fake browser's state; tests move `now` and read the rest. */
export const fake = {
  now: 0,
  frameQueue: new Map<number, () => void>(),
  nextHandle: 1,
  draws: [] as unknown[],
  elements: [] as FakeMedia[],
};

/** Runs the animation frame callbacks queued so far, like one display frame. */
export const runFrame = (): void => {
  const queued = [...fake.frameQueue.values()];
  fake.frameQueue = new Map();
  for (const callback of queued) {
    callback();
  }
};

const noop = (): undefined => undefined;

/** A 2D context that records drawn images and accepts every other call. */
const makeContext = (): unknown =>
  new Proxy(
    {
      drawImage: (image: unknown) => {
        fake.draws.push(image);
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

/** Installs the fake browser around every test of the calling file. */
export const installFakeBrowser = (): void => {
  const saved: Record<string, unknown> = {};
  beforeEach(() => {
    for (const key of SAVED_KEYS) {
      saved[key] = globals[key];
    }
    fake.now = 0;
    fake.frameQueue = new Map();
    fake.nextHandle = 1;
    fake.draws = [];
    fake.elements = [];
    globals.window = { devicePixelRatio: 2 };
    globals.performance = { now: () => fake.now };
    globals.requestAnimationFrame = (callback: () => void) => {
      const handle = fake.nextHandle++;
      fake.frameQueue.set(handle, callback);
      return handle;
    };
    globals.cancelAnimationFrame = (handle: number) => {
      fake.frameQueue.delete(handle);
    };
    globals.document = {
      createElement: (tag: string) => {
        if (tag === "canvas") {
          return makeCanvas();
        }
        const element = new FakeMedia(tag);
        fake.elements.push(element);
        return element;
      },
    };
  });
  afterEach(() => {
    for (const key of SAVED_KEYS) {
      globals[key] = saved[key];
    }
  });
};

/** Clip a: source 0 to 1000 ms at 1x. Clip b: source 2000 to 3000 ms at 2x. */
export const makeEdit = (): VideoEdit => {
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

export interface Setup {
  player: VideoPlayer;
  display: FakeMedia;
  camera: FakeMedia;
  mic: FakeMedia;
  canvas: ReturnType<typeof makeCanvas>;
  events: string[];
}

/**
 * A player over `media(overrides)`. Its elements are made in this order:
 * the display picture, the camera, the microphone.
 */
export const setup = (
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
  const [display, camera, mic] = fake.elements;
  if (camera) {
    camera.duration = 1;
  }
  return { player, display, camera, mic, canvas, events };
};

/** Picture elements of the display file, in lane order. */
export const displayPictures = (display: FakeMedia): FakeMedia[] =>
  fake.elements.filter(
    (element) => element.tag === "video" && element.src === display.src
  );
