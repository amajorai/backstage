// The work of an earlier session that was never saved (a crash, a quit).
import { loadRecovery, type StoredPages } from "@/lib/revision-storage";
import { loadSaveTime } from "@/lib/thumbnail-storage";
import type { ThumbnailItem } from "@/stores/use-gallery-store";

/** The recovery copy of a project, when it is newer than the saved project. */
export async function findUnsavedWork({
  id,
  updatedAt,
}: Pick<ThumbnailItem, "id" | "updatedAt">): Promise<StoredPages | null> {
  const recovery = await loadRecovery(id);
  if (!recovery) {
    return null;
  }
  const { savedAt, ...work } = recovery;
  return savedAt > (await loadSaveTime(id, updatedAt)) ? work : null;
}
