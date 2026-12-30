// The character set whose pictures keep a character looking the same.
import { useEffect, useMemo, useState } from "react";
import { useFullImages } from "@/hooks/use-full-images";
import { withItem } from "@/lib/toggle-in-set";
import { useFolderStore } from "@/stores/use-folder-store";
import { useGalleryStore } from "@/stores/use-gallery-store";

export type CharacterSet = ReturnType<typeof useCharacterSet>;

export function useCharacterSet() {
  const allFolders = useFolderStore((s) => s.folders);
  const thumbnails = useGalleryStore((s) => s.thumbnails);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(
    new Set()
  );
  const { urls } = useFullImages(selectedIds);

  const folders = useMemo(
    () => allFolders.filter((f) => f.isCharacterSet),
    [allFolders]
  );
  const images = useMemo(
    () => (folderId ? thumbnails.filter((t) => t.folderId === folderId) : []),
    [folderId, thumbnails]
  );
  // A set starts with all its images
  useEffect(() => {
    setSelectedIds(new Set(images.map((t) => t.id)));
  }, [images]);

  return {
    folderId,
    folders,
    images,
    selectAll: () => setSelectedIds(new Set(images.map((t) => t.id))),
    selectNone: () => setSelectedIds(new Set()),
    selectedIds,
    setFolderId,
    toggle: (id: string, selected: boolean) =>
      setSelectedIds((prev) => withItem(prev, id, selected)),
    urls,
  };
}
