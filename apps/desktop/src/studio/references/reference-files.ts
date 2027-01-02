// The files of a reference video, in `<appData>/references/<id>/`: the
// stills in `frames/`, and for a video that was dropped on the window a copy
// (`source.<ext>`) that stays only until the video was read.

import { convertFileSrc } from "@tauri-apps/api/core";
import { appDataDir, join } from "@tauri-apps/api/path";
import { mkdir, remove, writeFile } from "@tauri-apps/plugin-fs";
import { logger } from "@/lib/logger";
import {
  fileExtension,
  IMPORT_VIDEO_EXTENSIONS,
  MAX_DROPPED_VIDEO_BYTES,
} from "@/studio/lib/import-video";
import {
  isFrameName,
  isReferenceId,
} from "@/studio/references/sanitize-reference";
import type { VideoReference } from "@/studio/references/types";

const REFERENCES_FOLDER = "references";
const FRAMES_FOLDER = "frames";

/** A dropped file goes to disk in pieces, so it never sits in memory whole. */
const COPY_PIECE_BYTES = 8 * 1024 * 1024;

const referenceFolder = async (referenceId: string): Promise<string> =>
  join(await appDataDir(), REFERENCES_FOLDER, referenceId);

/** The address of a still for an `<img>` or `fetch`. */
export const stillUrl = async (
  referenceId: string,
  name: string
): Promise<string> => {
  // Both can come from an imported style: names only, never a path.
  if (!(isReferenceId(referenceId) && isFrameName(name))) {
    throw new Error("This is not a still of a reference video.");
  }
  return convertFileSrc(
    await join(await referenceFolder(referenceId), FRAMES_FOLDER, name)
  );
};

/** The pixels of a still. */
export const loadStill = async (
  referenceId: string,
  name: string
): Promise<ImageData> => {
  const response = await fetch(await stillUrl(referenceId, name));
  if (!response.ok) {
    throw new Error(`The still ${name} could not be opened.`);
  }
  const bitmap = await createImageBitmap(await response.blob());
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      throw new Error("The stills of the video could not be drawn.");
    }
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
};

/** Where the copy of a dropped file goes. */
export const droppedCopyPath = async (
  referenceId: string,
  fileName: string
): Promise<string> => {
  const extension = fileExtension(fileName);
  return join(
    await referenceFolder(referenceId),
    `source.${IMPORT_VIDEO_EXTENSIONS.includes(extension) ? extension : "mp4"}`
  );
};

/** Why a dropped file cannot be copied in, or null when it can. */
export const droppedFileProblem = (file: {
  name: string;
  size: number;
}): string | null => {
  if (file.size === 0) {
    return `${file.name} is empty.`;
  }
  return file.size > MAX_DROPPED_VIDEO_BYTES
    ? `${file.name} is larger than 2 GB. Use Add videos to pick it from disk instead.`
    : null;
};

export const copyDroppedFile = async (args: {
  file: File;
  path: string;
  referenceId: string;
  onProgress: (fraction: number) => void;
  signal: AbortSignal;
}): Promise<void> => {
  const { file, path, referenceId, onProgress, signal } = args;
  await mkdir(await referenceFolder(referenceId), { recursive: true });
  for (let at = 0; at < file.size; at += COPY_PIECE_BYTES) {
    signal.throwIfAborted();
    const piece = file.slice(at, at + COPY_PIECE_BYTES);
    await writeFile(path, new Uint8Array(await piece.arrayBuffer()), {
      append: at > 0,
    });
    onProgress(Math.min(1, (at + COPY_PIECE_BYTES) / file.size));
  }
  signal.throwIfAborted();
};

/** True when the video is our own copy of a dropped file, not the user's file. */
const isDroppedCopy = async (id: string, path: string): Promise<boolean> =>
  path === (await droppedCopyPath(id, path));

/**
 * Deletes the copy of a dropped video once it was read. Never touches a
 * file the user picked. A failure only leaves the copy until the reference
 * is removed.
 */
export const deleteDroppedCopy = async (
  reference: VideoReference
): Promise<void> => {
  const { id, source } = reference;
  if (source.type !== "file") {
    return;
  }
  try {
    if (await isDroppedCopy(id, source.path)) {
      await remove(source.path);
    }
  } catch (error) {
    logger.warn(
      { err: error, referenceId: id },
      "[References] Could not delete the copy of a dropped video"
    );
  }
};
