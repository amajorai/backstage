// An in-memory <video> for the tests of the code that loads, seeks and frees
// video elements: setting `src` fires "loadeddata" (or "error"), setting
// `currentTime` fires "seeked", each on a microtask.

export class FakeVideo extends EventTarget {
  crossOrigin = "";
  muted = false;
  preload = "";
  playsInline = false;
  videoWidth = 1280;
  videoHeight = 720;
  /** Every time set through `currentTime`, in order. */
  seeks: number[] = [];
  paused = false;
  loads = 0;
  /** The source was taken away with `removeAttribute("src")`. */
  released = false;
  /** Loading fires "error" instead of "loadeddata". */
  failLoad = false;
  /** Seeks fire "seeked"; false leaves them hanging. */
  answerSeeks = true;
  private source = "";
  private time = 0;

  get src(): string {
    return this.source;
  }

  set src(value: string) {
    this.source = value;
    queueMicrotask(() => {
      this.dispatchEvent(new Event(this.failLoad ? "error" : "loadeddata"));
    });
  }

  get currentTime(): number {
    return this.time;
  }

  set currentTime(value: number) {
    this.time = value;
    this.seeks.push(value);
    if (this.answerSeeks) {
      queueMicrotask(() => this.dispatchEvent(new Event("seeked")));
    }
  }

  pause(): void {
    this.paused = true;
  }

  removeAttribute(name: string): void {
    if (name === "src") {
      this.source = "";
      this.released = true;
    }
  }

  load(): void {
    this.loads += 1;
  }
}

/**
 * Replaces `document` with one that makes a FakeVideo for every
 * `createElement("video")`, passes it to `setup`, and lists it in the returned
 * array. Restoring the real `document` is up to the test file.
 */
export const installFakeVideos = (
  setup: (video: FakeVideo) => void = () => undefined
): FakeVideo[] => {
  const videos: FakeVideo[] = [];
  (globalThis as Record<string, unknown>).document = {
    createElement: (tag: string) => {
      if (tag !== "video") {
        throw new Error(`unexpected element ${tag}`);
      }
      const video = new FakeVideo();
      setup(video);
      videos.push(video);
      return video;
    },
  };
  return videos;
};
