// Thumbnails for an agent: measure the picture of a reference video, and put
// the thumbnail part of a style on the image open in front, or only see what
// it would change. The same actions as the Styles page and the editor.

import { fileExtension } from "@/studio/lib/import-video";
import {
  applyThumbnailPreview,
  type drawPage,
  previewThumbnailStyle,
  type ThumbnailEditor,
} from "@/studio/presets/edit-style/thumbnail-preview";
import {
  linkVideoId,
  measureReferenceThumbnail,
} from "@/studio/references/thumbnail-actions";
import {
  PICTURE_EXTENSIONS,
  type PictureTools,
} from "@/studio/references/thumbnail-picture";
import {
  findReference,
  findStyle,
  isNetworkPath,
  NO_STYLE,
} from "./style-lookup";
import { bool, fail, ok, str, type ToolHandlerTable } from "./types";

/** What needs a window; the real one is in `style-host.ts`. */
export interface ThumbnailToolHost {
  /** The image tab in front, or null. */
  activeImage: () => { projectId: string; editor: ThumbnailEditor } | null;
  draw: typeof drawPage;
  picture: PictureTools;
}

const NO_IMAGE =
  "No image project is open. Open one with backstage_open_project, then call this again.";
const NO_PICTURE =
  "This video has no picture on YouTube. Give the path of a picture on this computer.";
const NO_SUBJECT =
  "The person or thing in front could not be looked for. The first time needs the internet.";

/** Why this path cannot be a thumbnail, or null. */
const pathProblem = (path: string): string | null => {
  if (isNetworkPath(path)) {
    return `${path} is on another computer. Copy the picture to this one first.`;
  }
  return PICTURE_EXTENSIONS.includes(fileExtension(path))
    ? null
    : `${path} is not a picture. Use ${PICTURE_EXTENSIONS.join(", ")}.`;
};

export const createThumbnailHandlers = ({
  activeImage,
  draw,
  picture,
}: ThumbnailToolHost): ToolHandlerTable => ({
  backstage_measure_reference_thumbnail: async (args) => {
    const reference = await findReference(args);
    if (typeof reference === "string") {
      return fail(reference);
    }
    const path = str(args, "path");
    const problem = path === undefined ? null : pathProblem(path);
    if (problem) {
      return fail(problem);
    }
    if (path === undefined && !linkVideoId(reference)) {
      return fail(NO_PICTURE);
    }
    const { thumbnail, subjectLooked } = await measureReferenceThumbnail(
      {
        collectionId: str(args, "collectionId") ?? "",
        referenceId: reference.id,
        subject: true,
        ...(path === undefined ? {} : { path }),
      },
      picture
    );
    return ok({
      referenceId: reference.id,
      title: reference.title,
      thumbnail,
      ...(subjectLooked ? {} : { note: NO_SUBJECT }),
    });
  },

  backstage_apply_thumbnail_style: async (args) => {
    const style = await findStyle(args);
    if (!style) {
      return fail(NO_STYLE);
    }
    const part = style.value.thumbnail;
    if (!part) {
      return fail(
        `"${style.name}" has no thumbnail part. Measure thumbnails of its videos, or set one with backstage_save_style.`
      );
    }
    const image = activeImage();
    if (!image) {
      return fail(NO_IMAGE);
    }
    const wanted = str(args, "projectId");
    if (wanted !== undefined && wanted !== image.projectId) {
      return fail(
        `The image open in front is ${image.projectId}, not ${wanted}.`
      );
    }
    const preview = await previewThumbnailStyle(image.editor, part.value, draw);
    const previewOnly = bool(args, "previewOnly") ?? false;
    if (!previewOnly) {
      const now = activeImage();
      if (now?.projectId !== image.projectId) {
        return fail("Another image was opened in the meantime. Try again.");
      }
      applyThumbnailPreview(now.editor, preview);
    }
    return ok({
      projectId: image.projectId,
      applied: !previewOnly && preview.lines.length > 0,
      changes: preview.lines,
      notes: preview.notes,
    });
  },
});
