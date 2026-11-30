import { countLabel } from "@/lib/count-label";

/** What is being dragged inside the gallery: thumbnails or a folder chip. */
export type GalleryDrag =
  | { kind: "thumbnails"; ids: string[] }
  | { kind: "folder"; id: string };

/** The `text/plain` drag data for a gallery drag. */
export function encodeGalleryDrag(drag: GalleryDrag): string {
  return drag.kind === "thumbnails"
    ? `t:${JSON.stringify(drag.ids)}`
    : `f:${drag.id}`;
}

/** Reads gallery drag data back; null for anything else (files, text). */
export function parseGalleryDrag(raw: string): GalleryDrag | null {
  if (raw.startsWith("t:")) {
    return { kind: "thumbnails", ids: JSON.parse(raw.slice(2)) as string[] };
  }
  if (raw.startsWith("f:")) {
    return { kind: "folder", id: raw.slice(2) };
  }
  return null;
}

export type DropSide = "before" | "after";

/**
 * The id order after dropping `draggedId` before or after `targetId`, or null
 * when nothing moves (dropped on itself, or the dragged id is unknown).
 */
export function reorderIds(
  ids: string[],
  draggedId: string,
  targetId: string,
  side: DropSide | null
): string[] | null {
  if (draggedId === targetId || !ids.includes(draggedId)) {
    return null;
  }
  const without = ids.filter((id) => id !== draggedId);
  let index = without.indexOf(targetId);
  if (side === "after") {
    index += 1;
  }
  without.splice(index, 0, draggedId);
  return without;
}

/**
 * Toast text after moving thumbnails: "Moved to "X"" for one thumbnail moved
 * from its menu, "Moved 3 items to "X"" when a count is given, and "out of
 * folder" instead of a folder name when `folderName` is null.
 */
export function folderMoveMessage(
  folderName: string | null,
  count?: number
): string {
  const where = folderName === null ? "out of folder" : `to "${folderName}"`;
  return count === undefined
    ? `Moved ${where}`
    : `Moved ${countLabel(count, "item")} ${where}`;
}
