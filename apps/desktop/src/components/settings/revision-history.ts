// The revision history part of the storage settings: its size and its deletion.
import { toast } from "@yusufceng1z/ding-react";
import { messageOf } from "@/lib/error-message";
import { getRevisionStorageSize } from "@/lib/revision-storage";
import { useRevisionStore } from "@/stores/use-revision-store";

/** Bytes on the disk, or "unknown" when they cannot be read. */
export type RevisionSize = number | "unknown";

export async function readRevisionSize(): Promise<RevisionSize> {
  try {
    return await getRevisionStorageSize();
  } catch {
    return "unknown";
  }
}

/**
 * Deletes every revision, says how that went and answers the size that is
 * left. A deletion that breaks off can leave a part, so the size is read again.
 */
export async function purgeRevisionHistory(): Promise<RevisionSize> {
  try {
    await useRevisionStore.getState().purgeAllRevisions();
    toast.success("All revision history deleted");
  } catch (error) {
    toast.error("Failed to purge revision history", {
      description: messageOf(error),
    });
  }
  return readRevisionSize();
}
