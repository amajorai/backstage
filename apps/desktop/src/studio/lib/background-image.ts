// A background image the user picks can be anywhere on disk, but the asset
// protocol only serves the app's recordings and preset images folders
// (`app.security.assetProtocol` in `tauri.conf.json`). So a picked image is
// copied into the project folder, and a project saved by 2.0.9 or earlier,
// which kept the image's absolute path, gets its copy when it opens.

import { isAbsolute, join } from "@tauri-apps/api/path";
import { exists, readFile, writeFile } from "@tauri-apps/plugin-fs";
import {
  fileNameOf,
  imageExtensionOf,
  isInsideDir,
} from "@/studio/presets/preset-images";
import type { StudioProject } from "@/studio/types";

/** Prefix of a background image copied into a project folder. */
export const BACKGROUND_IMAGE_PREFIX = "background-";

const hex = (bytes: ArrayBuffer): string =>
  [...new Uint8Array(bytes)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

const UNSAFE_NAME_CHARS = /[^A-Za-z0-9_-]+/g;
const MAX_STEM_LENGTH = 40;

/**
 * Name of the copy of `sourcePath` in a project folder: one source, one name.
 * Keeps the image's own name, so the inspector still shows what was picked.
 */
export const backgroundImageName = async (
  sourcePath: string
): Promise<string> => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(sourcePath)
  );
  const file = fileNameOf(sourcePath);
  const dot = file.lastIndexOf(".");
  const stem = (dot > 0 ? file.slice(0, dot) : file)
    .replace(UNSAFE_NAME_CHARS, "-")
    .slice(0, MAX_STEM_LENGTH);
  const id = hex(digest).slice(0, 12);
  const base = stem ? `${id}-${stem}` : id;
  return `${BACKGROUND_IMAGE_PREFIX}${base}.${imageExtensionOf(sourcePath)}`;
};

/**
 * Copies an image into the project folder and returns the copy's file name
 * there. A copy made before is replaced, unless `keepExisting` (then it is
 * used as it is, even when the source is gone).
 */
export const copyBackgroundImage = async (
  projectDir: string,
  sourcePath: string,
  keepExisting = false
): Promise<string> => {
  const name = await backgroundImageName(sourcePath);
  const target = await join(projectDir, name);
  if (!(keepExisting && (await exists(target)))) {
    await writeFile(target, await readFile(sourcePath));
  }
  return name;
};

/**
 * The project with its background image moved into the project folder when
 * the image is an absolute path outside it. When the image cannot be copied
 * (gone, or not readable) the project comes back unchanged and the editor
 * shows it without that image, as before.
 */
export const adoptBackgroundImage = async <T extends StudioProject>(
  projectDir: string,
  project: T
): Promise<T> => {
  const { background } = project.edit.frame;
  if (
    background.type !== "image" ||
    !(await isAbsolute(background.path)) ||
    isInsideDir(background.path, projectDir)
  ) {
    return project;
  }
  try {
    const path = await copyBackgroundImage(projectDir, background.path, true);
    return {
      ...project,
      edit: {
        ...project.edit,
        frame: { ...project.edit.frame, background: { ...background, path } },
      },
    };
  } catch {
    return project;
  }
};
