import { useState } from "react";
import type { ThumbnailItem } from "@/stores/use-gallery-store";

export type ThumbnailDialogKind = "rename" | "delete" | "move";

/**
 * Which per-thumbnail dialog of the gallery is open, for which thumbnail,
 * and the rename draft. The thumbnail stays set after closing so the dialog
 * text does not change while it animates out.
 */
export function useThumbnailDialog() {
  const [kind, setKind] = useState<ThumbnailDialogKind | null>(null);
  const [thumbnail, setThumbnail] = useState<ThumbnailItem | null>(null);
  const [name, setName] = useState("");

  return {
    kind,
    thumbnail,
    name,
    setName,
    open: (next: ThumbnailDialogKind, target: ThumbnailItem) => {
      setThumbnail(target);
      if (next === "rename") {
        setName(target.name);
      }
      setKind(next);
    },
    close: () => setKind(null),
  };
}

export type ThumbnailDialogState = ReturnType<typeof useThumbnailDialog>;
