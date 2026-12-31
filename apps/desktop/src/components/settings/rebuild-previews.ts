// The preview part of the storage settings: makes missing previews again.
import { toast } from "@yusufceng1z/ding-react";

const previews = (count: number): string =>
  `${count} preview${count === 1 ? "" : "s"}`;

/**
 * Makes the preview of every project that shows none from its full picture,
 * and says how many worked and how many did not.
 */
export async function rebuildMissingPreviews(
  onProgress: (progress: string) => void
): Promise<void> {
  const { regeneratePreviewFromFull } = await import("@/lib/thumbnail-storage");
  const { useGalleryStore } = await import("@/stores/use-gallery-store");
  const { thumbnails, previewCache } = useGalleryStore.getState();
  const missing = thumbnails.filter((t) => !previewCache.has(t.id));
  let made = 0;
  for (const [index, t] of missing.entries()) {
    onProgress(`${index}/${missing.length}`);
    const url = await regeneratePreviewFromFull(t.id);
    if (url) {
      useGalleryStore.setState((s) => ({
        previewCache: new Map(s.previewCache).set(t.id, url),
      }));
      made++;
    }
  }
  const failed = missing.length - made;
  if (failed === 0) {
    toast.success(`Regenerated ${previews(made)}`);
    return;
  }
  const rest = made > 0 ? ` Regenerated ${previews(made)}.` : "";
  toast.error(`Could not regenerate ${previews(failed)}`, {
    description: `The full picture is missing or damaged, or the preview could not be saved.${rest}`,
  });
}
