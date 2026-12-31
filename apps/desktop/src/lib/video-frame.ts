// Still frames of a <video>: whether it has a picture, and taking one.

import {
  HAVE_CURRENT_DATA,
  mediaErrorMessage,
} from "@/studio/lib/player-media";

/** What a canvas gives when it is too big or empty: a data URL with no image. */
const EMPTY_DATA_URL = "data:,";

const hasPicture = (video: HTMLVideoElement): boolean =>
  video.videoWidth > 0 && video.videoHeight > 0;

/**
 * Why a video that loaded or failed cannot be shown, or null when it can. A
 * file whose picture cannot be decoded still loads for its sound, with a
 * width of 0.
 */
export const videoProblem = (video: HTMLVideoElement): string | null => {
  if (video.error) {
    return mediaErrorMessage(video);
  }
  return hasPicture(video)
    ? null
    : "The picture in this video cannot be shown here.";
};

/** The frame `video` shows now as a PNG data URL, or null when it fails. */
export const captureFrame = (
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement
): string | null => {
  const ctx = canvas.getContext("2d");
  // Without a frame at this moment the canvas would stay empty.
  if (!(ctx && hasPicture(video) && video.readyState >= HAVE_CURRENT_DATA)) {
    return null;
  }
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  try {
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/png");
    return dataUrl === EMPTY_DATA_URL ? null : dataUrl;
  } catch {
    return null;
  }
};
