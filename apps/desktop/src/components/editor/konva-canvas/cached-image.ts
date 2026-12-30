import type { MutableRefObject } from "react";
import { loadImage } from "@/lib/load-image";

type ImageCache = MutableRefObject<Map<string, HTMLImageElement>>;

/** The picture, when the canvas has read it already. */
export function decodedImage(
  cache: ImageCache,
  url: string
): HTMLImageElement | null {
  const cached = cache.current.get(url);
  return cached?.complete && cached.naturalWidth > 0 ? cached : null;
}

/** The picture; reads it when the canvas has not done so yet. */
export async function cachedImage(
  cache: ImageCache,
  url: string
): Promise<HTMLImageElement> {
  const cached = decodedImage(cache, url);
  if (cached) {
    return cached;
  }
  const img = await loadImage(url);
  cache.current.set(url, img);
  return img;
}
