// Reads what an export works on: the live editor, or the saved file.
import type { Size } from "@/lib/export-options";
import { loadImage } from "@/lib/load-image";
import type { EditorStore, Layer, Page } from "@/stores/use-editor-store";
import {
  type ThumbnailItem,
  useGalleryStore,
} from "@/stores/use-gallery-store";

export type SourcePage = Pick<Page, "layers">;

export interface ExportSource {
  pages: SourcePage[];
  size: Size;
  /** Page shown in the editor when the dialog opened (0 outside the editor). */
  startPageIndex: number;
}

/** The saved layers of an image as pages; old files hold one list of layers. */
export function toPages(data: Layer[] | Page[] | null): SourcePage[] {
  if (!data || data.length === 0) {
    return [];
  }
  return "layers" in data[0] ? (data as Page[]) : [{ layers: data as Layer[] }];
}

export function readLiveEditor(liveEditor: EditorStore): ExportSource {
  const { activePageIndex, canvasHeight, canvasWidth, pages } =
    liveEditor.getState();
  return {
    pages,
    size: { width: canvasWidth, height: canvasHeight },
    startPageIndex: Math.min(Math.max(0, activePageIndex), pages.length - 1),
  };
}

export async function readSaved(
  thumbnail: ThumbnailItem
): Promise<ExportSource> {
  const { loadFullImageForId, loadLayerDataForId } = useGalleryStore.getState();
  const pages = toPages(await loadLayerDataForId(thumbnail.id));
  const size = {
    width: thumbnail.canvasWidth || 0,
    height: thumbnail.canvasHeight || 0,
  };
  if (pages.length > 0 && !(size.width && size.height)) {
    const url = await loadFullImageForId(thumbnail.id);
    if (url) {
      const img = await loadImage(url);
      size.width = img.naturalWidth;
      size.height = img.naturalHeight;
    }
  }
  return { pages, size, startPageIndex: 0 };
}
