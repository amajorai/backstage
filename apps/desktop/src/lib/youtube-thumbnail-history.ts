// The thumbnails Backstage set on the user's videos, newest first, kept in
// the local database (`yt_thumbnail_history`). The upload dialog adds to
// it; the analytics panel lists it.

import { getDb } from "@/lib/db";

export interface ThumbnailHistoryEntry {
  id: string;
  videoId: string;
  /** A small JPEG data URL of the picture sent (older rows: YouTube's URL). */
  thumbnailUrl: string;
  projectId: string | null;
  note: string | null;
  /** Unix milliseconds. */
  uploadedAt: number;
}

export async function listThumbnailHistory(
  videoId: string
): Promise<ThumbnailHistoryEntry[]> {
  const db = await getDb();
  return await db.select<ThumbnailHistoryEntry[]>(
    "SELECT id, videoId, thumbnailUrl, projectId, note, uploadedAt FROM yt_thumbnail_history WHERE videoId = $1 ORDER BY uploadedAt DESC",
    [videoId]
  );
}

export async function recordThumbnailUpload(entry: {
  videoId: string;
  thumbnailUrl: string;
  projectId: string | null;
}): Promise<void> {
  const db = await getDb();
  await db.execute(
    "INSERT INTO yt_thumbnail_history (id, videoId, thumbnailUrl, projectId, uploadedAt) VALUES ($1, $2, $3, $4, $5)",
    [
      crypto.randomUUID(),
      entry.videoId,
      entry.thumbnailUrl,
      entry.projectId,
      Date.now(),
    ]
  );
}
