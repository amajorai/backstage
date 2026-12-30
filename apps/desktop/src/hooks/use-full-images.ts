// The full pictures of chosen gallery images, loaded when they are chosen.
import { useEffect, useRef, useState } from "react";
import { useGalleryStore } from "@/stores/use-gallery-store";

export interface FullImages {
  isLoading: (id: string) => boolean;
  /** The pictures that are loaded, in the order they were chosen. */
  urls: string[];
}

export function useFullImages(ids: ReadonlySet<string>): FullImages {
  const loadFullImageForId = useGalleryStore((s) => s.loadFullImageForId);
  // `null` is a picture that could not be loaded; choosing it again tries again
  const [images, setImages] = useState<ReadonlyMap<string, string | null>>(
    new Map()
  );
  const requested = useRef(new Set<string>());

  useEffect(() => {
    const store = (id: string, url: string | null) => {
      if (requested.current.has(id)) {
        setImages((prev) => new Map(prev).set(id, url));
      }
    };
    for (const id of requested.current) {
      if (!ids.has(id)) {
        requested.current.delete(id);
      }
    }
    setImages((prev) => new Map([...prev].filter(([id]) => ids.has(id))));
    for (const id of ids) {
      if (!requested.current.has(id)) {
        requested.current.add(id);
        loadFullImageForId(id)
          .then((url) => store(id, url))
          .catch(() => store(id, null));
      }
    }
  }, [ids, loadFullImageForId]);

  return {
    isLoading: (id) => ids.has(id) && !images.has(id),
    urls: [...ids].flatMap((id) => images.get(id) ?? []),
  };
}
