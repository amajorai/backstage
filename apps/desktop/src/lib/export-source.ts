// Reads what an export works on: the live editor, or the saved file.
import type { Size } from "@/lib/export-options";
import { loadImage } from "@/lib/load-image";
import { NEW_LAYER } from "@/stores/editor-store/page-layers";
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

/**
 * An image that was never edited has no saved layers, only its picture: one
 * page with that picture on it, as the editor opens it.
 */
async function readPlainPicture(id: string): Promise<ExportSource> {
  const url = await useGalleryStore.getState().loadFullImageForId(id);
  if (!url) {
    return { pages: [], size: { width: 0, height: 0 }, startPageIndex: 0 };
  }
  const { naturalHeight: height, naturalWidth: width } = await loadImage(url);
  const picture: Layer = {
    ...NEW_LAYER,
    id: crypto.randomUUID(),
    type: "image",
    name: "Image",
    dataUrl: url,
    width,
    height,
    cornerRadius: 0,
  };
  return {
    pages: [{ layers: [picture] }],
    size: { width, height },
    startPageIndex: 0,
  };
}

export async function readSaved(
  thumbnail: ThumbnailItem
): Promise<ExportSource> {
  const { loadFullImageForId, loadLayerDataForId } = useGalleryStore.getState();
  const pages = toPages(await loadLayerDataForId(thumbnail.id));
  if (pages.length === 0) {
    return await readPlainPicture(thumbnail.id);
  }
  const size = {
    width: thumbnail.canvasWidth || 0,
    height: thumbnail.canvasHeight || 0,
  };
  if (!(size.width && size.height)) {
    const url = await loadFullImageForId(thumbnail.id);
    if (url) {
      const img = await loadImage(url);
      size.width = img.naturalWidth;
      size.height = img.naturalHeight;
    }
  }
  return { pages, size, startPageIndex: 0 };
}
