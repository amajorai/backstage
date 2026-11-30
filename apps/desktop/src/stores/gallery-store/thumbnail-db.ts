import { getDb } from "@/lib/db";
import { logger } from "@/lib/logger";
import {
  executeForIdChunks,
  insertRows,
  type SqlExecutor,
} from "@/lib/sql-batch";
import type { ProjectMeta } from "@/stores/project-meta";
import type { GallerySet } from "./types";

const THUMBNAIL_COLUMNS = [
  "id",
  "name",
  "createdAt",
  "updatedAt",
  "canvasWidth",
  "canvasHeight",
] as const;

export function insertThumbnailRows(
  db: SqlExecutor,
  items: ProjectMeta[]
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

interface WriteOptions {
  /** Wraps the write in BEGIN / COMMIT and rolls back on failure. */
  transaction?: boolean;
}

/**
 * Runs a write against the database. A failure is logged with `failMessage`
 * and stored as the gallery's `dbError`; it never throws.
 */
export async function writeOrRecordError(
  set: GallerySet,
  failMessage: string,
  write: (db: SqlExecutor) => Promise<void>,
  { transaction = false }: WriteOptions = {}
): Promise<boolean> {
  try {
    const db = await getDb();
    if (transaction) await db.execute("BEGIN TRANSACTION");
    await write(db);
    if (transaction) await db.execute("COMMIT");
    return true;
  } catch (error) {
    logger.error({ err: error }, failMessage);
    if (transaction) {
      try {
        const db = await getDb();
        await db.execute("ROLLBACK");
      } catch {}
    }
    set({ dbError: String(error) });
    return false;
  }
}
