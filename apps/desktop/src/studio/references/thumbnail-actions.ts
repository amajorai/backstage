// The thumbnail of a reference video: YouTube's picture of its link, or a
// picture the user picked. It is measured on this computer, one picture at a
// time, and only the numbers and colours are saved with the reference.

import { create } from "zustand";
import { logger } from "@/lib/logger";
import { measureThumbnail } from "@/studio/references/measure/thumbnail";
import {
  changeReference,
  findReference,
} from "@/studio/references/references-store";
import {
  type OpenPicture,
  type PictureSource,
  type PictureTools,
  pictureTools,
} from "@/studio/references/thumbnail-picture";
import type {
  ReferenceThumbnail,
  VideoReference,
} from "@/studio/references/types";

interface ThumbnailState {
  /** References whose picture is measured now or soon. */
  measuring: ReadonlySet<string>;
}

export const useThumbnailStore = create<ThumbnailState>()(() => ({
  measuring: new Set(),
}));

const setMeasuring = (referenceId: string, on: boolean): void =>
  useThumbnailStore.setState(({ measuring }) => {
    const next = new Set(measuring);
    if (on) {
      next.add(referenceId);
    } else {
      next.delete(referenceId);
    }
    return { measuring: next };
  });

let last: Promise<unknown> = Promise.resolve();

/** The models hold one picture at a time. */
const afterTheOthers = <T>(task: () => Promise<T>): Promise<T> => {
  const run = last.then(task);
  last = run.catch(() => undefined);
  return run;
};

/** The video a link points to; undefined for a file or another site. */
export const linkVideoId = ({ source }: VideoReference): string | undefined =>
  source.type === "link" ? source.videoId : undefined;

const cutOutOrNull = async (
  picture: OpenPicture,
  referenceId: string
): Promise<ImageData | null> => {
  try {
    return await picture.cutOut();
  } catch (error) {
    // Without the internet the model may not be there yet.
    logger.warn(
      { err: error, referenceId },
      "[References] The subject of a thumbnail was not looked for"
    );
    return null;
  }
};

export interface MeasuredThumbnail {
  thumbnail: ReferenceThumbnail;
  /** False when the person or thing in front could not be looked for. */
  subjectLooked: boolean;
}

const sourceOf = (
  reference: VideoReference,
  path: string | undefined
): PictureSource => {
  if (path !== undefined) {
    return { from: "picture", path };
  }
  const videoId = linkVideoId(reference);
  if (!videoId) {
    throw new Error("This video has no picture on YouTube. Choose a picture.");
  }
  return { from: "link", videoId };
};

/**
 * Measures the thumbnail and saves what was found. Without `path` it is
 * YouTube's picture of the link. `subject` also looks for the person or
 * thing in front, with the background model of the image editor.
 */
export const measureReferenceThumbnail = async (
  args: {
    collectionId: string;
    referenceId: string;
    path?: string;
    subject: boolean;
  },
  tools: PictureTools = pictureTools
): Promise<MeasuredThumbnail> => {
  const { collectionId, referenceId, path, subject } = args;
  setMeasuring(referenceId, true);
  try {
    return await afterTheOthers(async () => {
      const reference = findReference(collectionId, referenceId);
      if (!reference) {
        throw new Error("This video is not in the collection any more.");
      }
      const source = sourceOf(reference, path);
      const picture = await tools.open(source);
      const lines = await tools.findText(picture.image);
      const front = subject ? await cutOutOrNull(picture, referenceId) : null;
      const found = measureThumbnail({
        image: picture.image,
        lines,
        ...(front ? { cutOut: front } : {}),
      });
      if (!found) {
        throw new Error("This picture is empty.");
      }
      const thumbnail: ReferenceThumbnail = { from: source.from, found };
      await changeReference(collectionId, referenceId, (latest) => ({
        ...latest,
        thumbnail,
      }));
      return { thumbnail, subjectLooked: front !== null };
    });
  } finally {
    setMeasuring(referenceId, false);
  }
};

/**
 * Measures the pictures of links that were just added, in the background and
 * without looking for a subject, since that can need a download. A picture
 * that fails is only left out: the user can measure it from the row.
 */
export const measureNewLinkPictures = async (
  collectionId: string,
  references: readonly VideoReference[],
  tools: PictureTools = pictureTools
): Promise<void> => {
  for (const reference of references) {
    if (!linkVideoId(reference) || reference.thumbnail) {
      continue;
    }
    try {
      await measureReferenceThumbnail(
        { collectionId, referenceId: reference.id, subject: false },
        tools
      );
    } catch (error) {
      logger.warn(
        { err: error, referenceId: reference.id },
        "[References] The picture of a link was not measured"
      );
    }
  }
};

/** Forgets what was found in the thumbnail. */
export const removeThumbnail = async (
  collectionId: string,
  referenceId: string
): Promise<void> => {
  await changeReference(
    collectionId,
    referenceId,
    ({ thumbnail: _old, ...kept }) => kept
  );
};
