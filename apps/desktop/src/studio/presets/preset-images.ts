// Background images of layout presets. A preset must not depend on the
// project it was saved from, so saving copies the image into the user's app
// data (`<appData>/preset-images/<id>.<ext>`) and the preset keeps that
// absolute path. Applying copies it once more, into the target project's
// folder, so the project keeps working after the preset is deleted and
// travels with its folder. Copies use read and write (the fs permissions the
// app already has). The page may only touch the app's folders and what the
// user picked in this run, so `exists` on any other path fails; that counts
// as a missing image.

import { appDataDir, isAbsolute, join } from "@tauri-apps/api/path";
import {
  exists,
  mkdir,
  readFile,
  remove,
  writeFile,
} from "@tauri-apps/plugin-fs";
import { projectPath } from "@/studio/lib/project-storage";

export const PRESET_IMAGE_DIR = "preset-images";
/** Prefix of a preset's image copied into a project folder. */
export const PROJECT_PRESET_IMAGE_PREFIX = "preset-background-";

const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif", "bmp"];
const SEPARATORS = /[\\/]/;

export class PresetImageMissingError extends Error {
  readonly path: string;

  constructor(path: string) {
    super(`The background image could not be found: ${path}`);
    this.name = "PresetImageMissingError";
    this.path = path;
  }
}

/** Last part of a Windows or POSIX path. */
export const fileNameOf = (path: string): string =>
  path.split(SEPARATORS).filter(Boolean).at(-1) ?? "";

/** Lower-case image extension of a path, `png` when it has no known one. */
export const imageExtensionOf = (path: string): string => {
  const name = fileNameOf(path);
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  return IMAGE_EXTENSIONS.includes(extension) ? extension : "png";
};

const TRAILING_SLASHES = /\/+$/;

const comparable = (path: string): string =>
  path.replaceAll("\\", "/").replace(TRAILING_SLASHES, "").toLowerCase();

/** True when `path` is a file inside `dir` (either separator, any case). */
export const isInsideDir = (path: string, dir: string): boolean =>
  comparable(path).startsWith(`${comparable(dir)}/`);

/** Name of a preset image inside a project folder. */
export const projectImageName = (presetImagePath: string): string =>
  `${PROJECT_PRESET_IMAGE_PREFIX}${fileNameOf(presetImagePath)}`;

/** True when `path` exists and the page may read it. */
const existsHere = (path: string): Promise<boolean> =>
  exists(path).catch(() => false);

const presetImageDir = async (): Promise<string> =>
  await join(await appDataDir(), PRESET_IMAGE_DIR);

/**
 * Copies a project's background image (a file name in the project folder or
 * an absolute path) into the preset images folder. Returns the copy's
 * absolute path. Throws `PresetImageMissingError` when the image is gone.
 */
export const storePresetImage = async (
  projectDir: string,
  imagePath: string,
  id: string = crypto.randomUUID()
): Promise<string> => {
  const source = await projectPath(projectDir, imagePath);
  if (!(await existsHere(source))) {
    throw new PresetImageMissingError(source);
  }
  const dir = await presetImageDir();
  await mkdir(dir, { recursive: true });
  const target = await join(dir, `${id}.${imageExtensionOf(imagePath)}`);
  await writeFile(target, await readFile(source));
  return target;
};

/**
 * Puts a preset's image into a project folder and returns its file name
 * there, or null when the preset's image is gone. A copy that is already
 * there (the preset was applied before) is used as it is.
 */
export const importPresetImage = async (
  projectDir: string,
  presetImagePath: string
): Promise<string | null> => {
  const name = projectImageName(presetImagePath);
  const target = await join(projectDir, name);
  if (await exists(target)) {
    return name;
  }
  if (
    !(
      (await isAbsolute(presetImagePath)) && (await existsHere(presetImagePath))
    )
  ) {
    return null;
  }
  await writeFile(target, await readFile(presetImagePath));
  return name;
};

/**
 * Deletes a preset's image copy. Only files inside the preset images folder
 * are ever deleted; a missing file is not an error.
 */
export const removePresetImage = async (path: string): Promise<void> => {
  if (!isInsideDir(path, await presetImageDir())) {
    return;
  }
  if (await exists(path)) {
    await remove(path);
  }
};
