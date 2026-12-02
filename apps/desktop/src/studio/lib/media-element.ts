// Loading, seeking and freeing the <video> and <img> elements that the
// exporter, the seek frame reader and the poster draw onto a canvas. Every
// wait has a timeout, so a file the webview cannot play fails instead of
// hanging.

/** Longest wait for a video's first frame or an image to load. */
export const MEDIA_LOAD_TIMEOUT_MS = 20_000;
/** Longest wait for a video to land on a new time. */
export const SEEK_TIMEOUT_MS = 10_000;

/**
 * The error text of a wait. A plain string names the step instead:
 * "Loading the recording" fails with "Loading the recording failed" or
 * "Loading the recording timed out".
 */
export type MediaWaitErrors = string | { failed: string; timedOut: string };

const errorText = (
  errors: MediaWaitErrors
): { failed: string; timedOut: string } =>
  typeof errors === "string"
    ? { failed: `${errors} failed`, timedOut: `${errors} timed out` }
    : errors;

/**
 * Resolves when `target` fires `successEvent`. Rejects when it fires "error"
 * first or after `timeoutMs`. Call it before the action that starts the
 * event (setting `src` or `currentTime`), so a fast event is not missed.
 */
export const waitForEvent = (
  target: EventTarget,
  successEvent: string,
  errors: MediaWaitErrors,
  timeoutMs: number
): Promise<void> => {
  const { failed, timedOut } = errorText(errors);
  return new Promise((resolve, reject) => {
    const cleanup = (): void => {
      clearTimeout(timer);
      target.removeEventListener(successEvent, onSuccess);
      target.removeEventListener("error", onError);
    };
    const onSuccess = (): void => {
      cleanup();
      resolve();
    };
    const onError = (): void => {
      cleanup();
      reject(new Error(failed));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(timedOut));
    }, timeoutMs);
    target.addEventListener(successEvent, onSuccess, { once: true });
    target.addEventListener("error", onError, { once: true });
  });
};

/** Sets `src` and waits for `readyEvent`. */
const loadSource = async (
  element: HTMLVideoElement | HTMLImageElement,
  readyEvent: string,
  url: string,
  errors: MediaWaitErrors,
  timeoutMs: number
): Promise<void> => {
  const ready = waitForEvent(element, readyEvent, errors, timeoutMs);
  element.src = url;
  await ready;
};

/**
 * A muted video that preloads. The asset protocol is another origin: without
 * CORS mode the canvas that draws this video becomes tainted and cannot be
 * read or encoded.
 */
export const createVideoElement = (): HTMLVideoElement => {
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.preload = "auto";
  video.playsInline = true;
  return video;
};

/** Points `video` at `url` and waits until its first frame can be drawn. */
export const loadVideo = (
  video: HTMLVideoElement,
  url: string,
  errors: MediaWaitErrors,
  timeoutMs = MEDIA_LOAD_TIMEOUT_MS
): Promise<void> => loadSource(video, "loadeddata", url, errors, timeoutMs);

/** A loaded image from `url`, in CORS mode like `createVideoElement`. */
export const loadImage = async (
  url: string,
  errors: MediaWaitErrors,
  timeoutMs = MEDIA_LOAD_TIMEOUT_MS
): Promise<HTMLImageElement> => {
  const image = new Image();
  image.crossOrigin = "anonymous";
  await loadSource(image, "load", url, errors, timeoutMs);
  return image;
};

/** Moves `video` to `seconds` and waits until that frame is shown. */
export const seekVideo = async (
  video: HTMLVideoElement,
  seconds: number,
  errors: MediaWaitErrors,
  timeoutMs = SEEK_TIMEOUT_MS
): Promise<void> => {
  const seeked = waitForEvent(video, "seeked", errors, timeoutMs);
  video.currentTime = seconds;
  await seeked;
};

/** Stops `video` and lets the webview free its file and decoder. */
export const releaseVideo = (video: HTMLVideoElement): void => {
  video.pause();
  video.removeAttribute("src");
  video.load();
};
