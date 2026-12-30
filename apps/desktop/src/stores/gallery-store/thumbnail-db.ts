import { getDb } from "@/lib/db";
import { logger } from "@/lib/logger";
import {
  executeForIdChunks,
  insertRows,
  type SqlExecutor,
} from "@/lib/sql-batch";
import type { GallerySet, ThumbnailItem } from "./types";

const THUMBNAIL_COLUMNS = [
  "id",
  "name",
  "createdAt",
  "updatedAt",
  "canvasWidth",
  "canvasHeight",
  "folderId",
] as const;

export function insertThumbnailRows(
  db: SqlExecutor,
  items: ThumbnailItem[]
): Promise<void> {
  return insertRows(
    db,
    "thumbnails",
    THUMBNAIL_COLUMNS,
    items.map((item) => [
      item.id,
      item.name,
      item.createdAt,
      item.updatedAt,
      item.canvasWidth || null,
      item.canvasHeight || null,
      item.folderId ?? null,
    ])
  );
}

export function deleteThumbnailRows(
  db: SqlExecutor,
  ids: string[]
): Promise<void> {
  return executeForIdChunks(
    db,
    ids,
    (list) => `DELETE FROM thumbnails WHERE id IN (${list})`
  );
}

/** The folder a project is in, or null when it has none or cannot be read. */
export async function readFolderId(id: string): Promise<string | null> {
  try {
    const db = await getDb();
    const [row] = await db.select<{ folderId: string | null }[]>(
      "SELECT folderId FROM thumbnails WHERE id = $1",
      [id]
    );
    return row?.folderId ?? null;
  } catch (error) {
    logger.error({ err: error }, "[Gallery] Failed to read a project's folder");
    return null;
  }
}

/**
 * Runs a write against the database. A failure is logged with `failMessage`
 * and stored as the gallery's `dbError`; it never throws.
 *
 * No BEGIN / COMMIT here: the SQL plugin runs each statement on any of its
 * connections, so a COMMIT can miss the one that began. That one then keeps
 * the database locked, and every later write waits and fails.
 */
export async function writeOrRecordError(
  set: GallerySet,
  failMessage: string,
  write: (db: SqlExecutor) => Promise<void>
): Promise<boolean> {
  try {
    await write(await getDb());
    return true;
  } catch (error) {
    logger.error({ err: error }, failMessage);
    set({ dbError: String(error) });
    return false;
  }
}
