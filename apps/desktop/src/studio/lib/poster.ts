// The poster of a recording: one JPEG of its first kept frame, saved as
// `poster.jpg` in the project folder, so the gallery shows a still image
// instead of opening every video file.

import { writeFile } from "@tauri-apps/plugin-fs";
import {
  createVideoElement,
  loadVideo,
  releaseVideo,
  seekVideo,
} from "@/studio/lib/media-element";
import { mediaUrl, projectPath } from "@/studio/lib/project-storage";
import { POSTER_FILE_NAME } from "@/studio/lib/recording-library";
import type { StudioProject } from "@/studio/types";

const POSTER_WIDTH = 640;
const POSTER_QUALITY = 0.82;
const LOAD_TIMEOUT_MS = 15_000;
/** A little after the first kept frame: the very first one is often black. */
const POSTER_LEAD_MS = 150;

/** One wording for every step of reading the screen file. */
const READ_ERRORS = {
  failed: "The screen recording could not be read",
  timedOut: "Reading the screen recording took too long",
};

export interface PosterPlan {
  /** Where to seek in the screen file, in ms. */
  seekMs: number;
  width: number;
  height: number;
}

/**
 * Where the poster frame is and how big the poster is. Pure, unit-tested:
 * a little after the first kept frame (in file time, so the track offset is
 * taken off), never past the last frame, at most 640 px wide.
 * Null when the video has no picture size or the project has no recording.
 */
export const posterPlan = (
  project: StudioProject,
  video: { durationMs: number; width: number; height: number }
): PosterPlan | null => {
  const { display } = project.sources;
  if (!display) {
    return null;
  }
  const firstKeptMs = project.edit.clips[0]?.sourceStart ?? 0;
  const mediaMs = Math.max(0, firstKeptMs - display.offsetMs) + POSTER_LEAD_MS;
  const durationMs =
    Number.isFinite(video.durationMs) && video.durationMs > 0
      ? video.durationMs
      : display.durationMs;
  const sourceWidth = video.width || display.width;
  const sourceHeight = video.height || display.height;
  if (!(sourceWidth > 0 && sourceHeight > 0)) {
    return null;
  }
  const width = Math.min(POSTER_WIDTH, sourceWidth);
  return {
    seekMs: Math.min(mediaMs, Math.max(0, durationMs - 50)),
    width,
    height: Math.round((width / sourceWidth) * sourceHeight),
  };
};

/**
 * Draws the first kept frame of the project's screen track and writes it as
 * `poster.jpg`. Returns the file name, or throws when the video cannot be
 * read (the gallery then shows the video's own first frame).
 */
export const savePoster = async (
  projectDir: string,
  project: StudioProject
): Promise<string> => {
  const { display } = project.sources;
  if (!display) {
    throw new Error(
      "The project has no screen recording to draw a poster from"
    );
  }
  const video = createVideoElement();
  /** The plan for the video as it reports itself now. */
  const planNow = (): PosterPlan => {
    const plan = posterPlan(project, {
      durationMs: video.duration * 1000,
      width: video.videoWidth,
      height: video.videoHeight,
    });
    if (!plan) {
      throw new Error("The screen recording has no picture");
    }
    return plan;
  };
  try {
    await loadVideo(
      video,
      await mediaUrl(projectDir, display.path),
      READ_ERRORS,
      LOAD_TIMEOUT_MS
    );
    await seekVideo(
      video,
      planNow().seekMs / 1000,
      READ_ERRORS,
      LOAD_TIMEOUT_MS
    );
    // The size is read again after the seek: some files report it late.
    const { width, height } = planNow();
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("This system cannot draw the poster");
    }
    context.drawImage(video, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", POSTER_QUALITY)
    );
    if (!blob) {
      throw new Error("The poster could not be encoded");
    }
    await writeFile(
      await projectPath(projectDir, POSTER_FILE_NAME),
      new Uint8Array(await blob.arrayBuffer())
    );
    return POSTER_FILE_NAME;
  } finally {
    releaseVideo(video);
  }
};
