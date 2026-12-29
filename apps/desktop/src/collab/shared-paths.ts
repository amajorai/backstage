// File paths in a shared edit. The edit names files (the background image,
// the media bin), and in a session those names come from other people's
// computers. A path to anywhere else must never reach this computer's file
// access: a network path alone makes Windows send the user's credentials to
// the server it names. So a shared edit only names files inside the project
// folder, by plain relative names, and never says where a file came from on
// someone's disk.

import {
  DEFAULT_FRAME_STYLE,
  type MediaAsset,
  type VideoEdit,
} from "@/studio/types";

/**
 * `name.png` or `media/name.mp4`: no drive, no `..`, no other folder, no
 * network path, no stream name.
 */
const PROJECT_FILE = /^(?:media\/)?[\w-][\w .()-]{0,199}$/;

export const isProjectFileName = (path: unknown): path is string =>
  typeof path === "string" && PROJECT_FILE.test(path);

const shareableAsset = (asset: MediaAsset): MediaAsset | null => {
  if (!isProjectFileName(asset?.path)) {
    return null;
  }
  const { originalPath, reversedPath, ...rest } = asset;
  const keepsReversed = isProjectFileName(reversedPath);
  if (
    originalPath === undefined &&
    (reversedPath === undefined || keepsReversed)
  ) {
    return asset;
  }
  return keepsReversed ? { ...rest, reversedPath } : rest;
};

const shareableMedia = (media: readonly MediaAsset[]): MediaAsset[] =>
  media.flatMap((asset) => shareableAsset(asset) ?? []);

/**
 * The edit with only paths that may be shared: a background image from
 * elsewhere becomes the default background, media from elsewhere is left
 * out, and the place a file was imported from is removed.
 */
export const withSharedPaths = (edit: VideoEdit): VideoEdit => {
  const background = edit.frame?.background;
  const frame =
    background?.type === "image" && !isProjectFileName(background.path)
      ? { ...edit.frame, background: DEFAULT_FRAME_STYLE.background }
      : edit.frame;
  if (edit.media === undefined) {
    return { ...edit, frame };
  }
  const media = Array.isArray(edit.media) ? shareableMedia(edit.media) : [];
  return { ...edit, frame, media };
};
