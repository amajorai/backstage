import { appDataDir, join } from "@tauri-apps/api/path";
import { exists, readFile, remove, rename } from "@tauri-apps/plugin-fs";
import {
  bytesToDataUrl,
  dataUrlToBytes,
  ensureDir,
  writeFileWhole,
} from "@/lib/fs-utils";
import { logger } from "@/lib/logger";
import { migrate } from "@/lib/schema-migration";

const THUMBNAIL_ID = /^[a-zA-Z0-9_-]{1,200}$/;
function assertThumbnailId(id: string): void {
  if (!THUMBNAIL_ID.test(id)) {
    throw new Error("Invalid thumbnail identifier");
  }
}

const THUMBNAILS_DIR = "thumbnails";
const LAYERS_SCHEMA_VERSION = 1;
const PREVIEW_SIZE = 1920; // Preview thumbnail max dimension in pixels
const FULL_IMAGE_QUALITY = 0.92;
const PREVIEW_IMAGE_QUALITY = 0.8;

/**
 * Get the base thumbnails directory path
 */
async function getThumbnailsBaseDir(): Promise<string> {
  const appData = await appDataDir();
  return await join(appData, THUMBNAILS_DIR);
}

/**
 * Get the directory path for a specific thumbnail
 */
async function getThumbDir(id: string): Promise<string> {
  const baseDir = await getThumbnailsBaseDir();
  assertThumbnailId(id);
  return await join(baseDir, id);
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve(img);
    };
    img.onerror = () => reject(new Error("Failed to load image data URL"));
    img.src = dataUrl;
  });
}

function getScaledDimensions(
  width: number,
  height: number,
  maxDimension?: number
): { width: number; height: number } {
  if (!maxDimension || Math.max(width, height) <= maxDimension) {
    return { width, height };
  }

  if (width > height) {
    return {
      width: maxDimension,
      height: Math.round((height * maxDimension) / width),
    };
  }

  return {
    width: Math.round((width * maxDimension) / height),
    height: maxDimension,
  };
}

/** Rows read at a time, so a very large picture is not in memory twice. */
const OPAQUE_SCAN_ROWS = 256;

/** Whether no pixel is see-through. False when the pixels cannot be read. */
function isOpaque(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): boolean {
  try {
    for (let top = 0; top < height; top += OPAQUE_SCAN_ROWS) {
      const rows = Math.min(OPAQUE_SCAN_ROWS, height - top);
      const { data } = ctx.getImageData(0, top, width, rows);
      for (let alpha = 3; alpha < data.length; alpha += 4) {
        if (data[alpha] !== 255) {
          return false;
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * The canvas as WebP. When it cannot be written as WebP (the macOS webview has
 * no encoder, and WebP ends at 16383 pixels a side) an opaque picture becomes
 * a JPEG, and one with transparency a PNG.
 */
function encodeCanvas(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  quality: number
): string {
  const encoded = canvas.toDataURL("image/webp", quality);
  if (encoded.startsWith("data:image/webp;base64,")) {
    return encoded;
  }
  const type = isOpaque(ctx, canvas.width, canvas.height)
    ? "image/jpeg"
    : "image/png";
  const fallback = canvas.toDataURL(type, quality);
  if (!fallback.startsWith(`data:${type};base64,`)) {
    throw new Error("Failed to encode image");
  }
  return fallback;
}

async function encodeImage(
  dataUrl: string,
  quality: number,
  maxDimension?: number
): Promise<string> {
  const img = await loadImage(dataUrl);
  const dimensions = getScaledDimensions(img.width, img.height, maxDimension);

  const canvas = document.createElement("canvas");
  canvas.width = dimensions.width;
  canvas.height = dimensions.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not get canvas context");
  }

  ctx.drawImage(img, 0, 0, dimensions.width, dimensions.height);
  return encodeCanvas(canvas, ctx, quality);
}

/**
 * A stored image as a data URL. The files are always named .webp, but hold
 * JPEG or PNG when the webview could not write WebP, so the bytes decide.
 */
function storedImageUrl(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    return bytesToDataUrl(bytes, "image/jpeg");
  }
  if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    return bytesToDataUrl(bytes, "image/png");
  }
  return bytesToDataUrl(bytes, "image/webp");
}

/**
 * Generate a preview thumbnail from a data URL.
 */
function generatePreview(dataUrl: string): Promise<string> {
  return encodeImage(dataUrl, PREVIEW_IMAGE_QUALITY, PREVIEW_SIZE);
}

/**
 * Regenerate preview.webp for an existing thumbnail from its full.webp.
 * Returns the new preview data URL, or null if full image not found.
 */
export async function regeneratePreviewFromFull(
  id: string
): Promise<string | null> {
  try {
    const fullDataUrl = await loadFullImage(id);
    if (!fullDataUrl) {
      return null;
    }

    const previewDataUrl = await generatePreview(fullDataUrl);
    const thumbDir = await getThumbDir(id);
    const previewPath = await join(thumbDir, "preview.webp");
    await writeFileWhole(previewPath, dataUrlToBytes(previewDataUrl));
    return previewDataUrl;
  } catch (error) {
    logger.error(
      { err: error, thumbnailId: id },
      "[ThumbnailStorage] Failed to regenerate preview"
    );
    return null;
  }
}

/**
 * Save a thumbnail (full image + preview) to file storage
 */
export async function saveThumbnail(
  id: string,
  dataUrl: string
): Promise<{ previewUrl: string }> {
  const thumbDir = await getThumbDir(id);

  // Encode both before touching the disk: a damaged picture leaves nothing
  const fullDataUrl = await encodeImage(dataUrl, FULL_IMAGE_QUALITY);
  const previewDataUrl = await generatePreview(fullDataUrl);

  await ensureDir(thumbDir);
  const fullPath = await join(thumbDir, "full.webp");
  const fullBytes = dataUrlToBytes(fullDataUrl);
  await writeFileWhole(fullPath, fullBytes);

  const previewPath = await join(thumbDir, "preview.webp");
  const previewBytes = dataUrlToBytes(previewDataUrl);
  await writeFileWhole(previewPath, previewBytes);

  return { previewUrl: previewDataUrl };
}

/**
 * Load preview image for gallery display
 */
export async function loadPreview(id: string): Promise<string | null> {
  try {
    const thumbDir = await getThumbDir(id);
    const previewPath = await join(thumbDir, "preview.webp");

    if (!(await exists(previewPath))) {
      return null;
    }

    const bytes = await readFile(previewPath);
    return storedImageUrl(bytes);
  } catch (error) {
    logger.error(
      { err: error, thumbnailId: id },
      "[ThumbnailStorage] Failed to load preview"
    );
    return null;
  }
}

/**
 * Load full image for editor
 */
export async function loadFullImage(id: string): Promise<string | null> {
  try {
    const thumbDir = await getThumbDir(id);
    const fullPath = await join(thumbDir, "full.webp");

    if (!(await exists(fullPath))) {
      return null;
    }

    const bytes = await readFile(fullPath);
    return storedImageUrl(bytes);
  } catch (error) {
    logger.error(
      { err: error, thumbnailId: id },
      "[ThumbnailStorage] Failed to load full image"
    );
    return null;
  }
}

interface LayerFileV1 {
  schemaVersion: 1;
  layers: unknown[];
}

const layerMigrations = {
  0: (d: Record<string, unknown>) => ({ ...d, schemaVersion: 1 }),
} as const;

/**
 * Save layer data to file
 */
export async function saveLayerData(
  id: string,
  layers: unknown[]
): Promise<void> {
  const thumbDir = await getThumbDir(id);
  await ensureDir(thumbDir);

  const layersPath = await join(thumbDir, "layers.json");
  const data: LayerFileV1 = { schemaVersion: LAYERS_SCHEMA_VERSION, layers };
  await writeFileWhole(
    layersPath,
    new TextEncoder().encode(JSON.stringify(data))
  );
}

/**
 * Read the layer data of a project: null when it has none (an image that was
 * never edited). Throws when the file is there but cannot be read, so the
 * editor never takes a damaged project for a plain image and saves over it.
 */
export async function readLayerData(id: string): Promise<unknown[] | null> {
  const thumbDir = await getThumbDir(id);
  const layersPath = await join(thumbDir, "layers.json");

  if (!(await exists(layersPath))) {
    return null;
  }

  const bytes = await readFile(layersPath);
  const raw = JSON.parse(new TextDecoder().decode(bytes));
  // v0 wrote a bare layer array
  if (Array.isArray(raw)) {
    return raw;
  }
  const { layers } = migrate<LayerFileV1>(
    raw,
    layerMigrations,
    LAYERS_SCHEMA_VERSION
  );
  if (!Array.isArray(layers)) {
    throw new Error("The layer file holds no layers");
  }
  return layers;
}

/**
 * Load layer data to look at (an export). A damaged file reads as none.
 */
export async function loadLayerData(id: string): Promise<unknown[] | null> {
  try {
    return await readLayerData(id);
  } catch (error) {
    logger.error(
      { err: error, thumbnailId: id },
      "[ThumbnailStorage] Failed to load layers"
    );
    return null;
  }
}

/**
 * Delete a thumbnail and all its files
 */
export async function deleteThumbnailFiles(id: string): Promise<void> {
  try {
    const thumbDir = await getThumbDir(id);
    if (await exists(thumbDir)) {
      await remove(thumbDir, { recursive: true });
    }
  } catch (error) {
    logger.error(
      { err: error, thumbnailId: id },
      "[ThumbnailStorage] Failed to delete"
    );
  }
}

/**
 * Check if a thumbnail's files exist
 */
export async function thumbnailFilesExist(id: string): Promise<boolean> {
  try {
    const thumbDir = await getThumbDir(id);
    const fullPath = await join(thumbDir, "full.webp");
    return await exists(fullPath);
  } catch {
    return false;
  }
}

// ============ TRASH FUNCTIONS ============

const TRASH_DIR = "trash";

/**
 * Get the base trash directory path
 */
async function getTrashBaseDir(): Promise<string> {
  const appData = await appDataDir();
  return await join(appData, TRASH_DIR);
}

/**
 * Get the directory path for a specific trashed thumbnail
 */
async function getTrashDir(id: string): Promise<string> {
  const baseDir = await getTrashBaseDir();
  assertThumbnailId(id);
  return await join(baseDir, id);
}

/**
 * Move thumbnail files to trash (fast directory rename). Throws when they
 * could not be moved, so the caller keeps the entry that leads to them.
 */
export async function moveFilesToTrash(id: string): Promise<void> {
  try {
    const thumbDir = await getThumbDir(id);
    const trashDir = await getTrashDir(id);

    if (!(await exists(thumbDir))) {
      logger.warn(
        { thumbnailId: id },
        "[ThumbnailStorage] Source dir not found"
      );
      return;
    }

    // Ensure parent trash directory exists
    const trashBaseDir = await getTrashBaseDir();
    await ensureDir(trashBaseDir);

    // Use rename for instant move (no read/write needed)
    await rename(thumbDir, trashDir);
    logger.info({ thumbnailId: id }, "[ThumbnailStorage] Moved to trash");
  } catch (error) {
    logger.error(
      { err: error, thumbnailId: id },
      "[ThumbnailStorage] Failed to move to trash"
    );
    throw error;
  }
}

/**
 * Restore thumbnail files from trash (fast directory rename). Throws when
 * they could not be moved.
 */
export async function restoreFilesFromTrash(id: string): Promise<void> {
  try {
    const trashDir = await getTrashDir(id);
    const thumbDir = await getThumbDir(id);

    if (!(await exists(trashDir))) {
      logger.warn(
        { thumbnailId: id },
        "[ThumbnailStorage] Trash dir not found"
      );
      return;
    }

    // Ensure parent thumbnails directory exists
    const thumbBaseDir = await getThumbnailsBaseDir();
    await ensureDir(thumbBaseDir);

    // Use rename for instant move
    await rename(trashDir, thumbDir);
    logger.info({ thumbnailId: id }, "[ThumbnailStorage] Restored from trash");
  } catch (error) {
    logger.error(
      { err: error, thumbnailId: id },
      "[ThumbnailStorage] Failed to restore from trash"
    );
    throw error;
  }
}

/**
 * Permanently delete files from trash. Throws when files are left.
 */
export async function deleteFromTrash(id: string): Promise<void> {
  try {
    const trashDir = await getTrashDir(id);
    if (await exists(trashDir)) {
      await remove(trashDir, { recursive: true });
      logger.info(
        { thumbnailId: id },
        "[ThumbnailStorage] Permanently deleted from trash"
      );
    }
  } catch (error) {
    logger.error(
      { err: error, thumbnailId: id },
      "[ThumbnailStorage] Failed to delete from trash"
    );
    throw error;
  }
}

/**
 * Load preview from trash
 */
export async function loadTrashPreview(id: string): Promise<string | null> {
  try {
    const trashDir = await getTrashDir(id);
    const previewPath = await join(trashDir, "preview.webp");

    if (!(await exists(previewPath))) {
      return null;
    }

    const bytes = await readFile(previewPath);
    return storedImageUrl(bytes);
  } catch (error) {
    logger.error(
      { err: error, thumbnailId: id },
      "[ThumbnailStorage] Failed to load trash preview"
    );
    return null;
  }
}
