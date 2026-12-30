// Fills an image tab's store with the project it opens.
import { toPages } from "@/lib/export-source";
import { loadImage } from "@/lib/load-image";
import type { EditorStore, Layer } from "@/stores/use-editor-store";
import {
  type ThumbnailItem,
  useGalleryStore,
} from "@/stores/use-gallery-store";

const isBackground = (l: Layer): boolean =>
  l.name === "Background" && l.type === "shape" && l.x === 0 && l.y === 0;

/** An image without saved layers: the image itself on a canvas of its size. */
function openPlainImage(store: EditorStore, img: HTMLImageElement): void {
  const { naturalHeight: height, naturalWidth: width, src } = img;
  // Resize canvas and Background layer without pushing a history entry
  store.setState((state) => {
    const pages = state.pages.map((page) => ({
      ...page,
      layers: page.layers.map((l) =>
        isBackground(l) ? { ...l, width, height } : l
      ),
    }));
    return {
      canvasWidth: width,
      canvasHeight: height,
      pages,
      layers: pages[state.activePageIndex]?.layers ?? [],
    };
  });
  store.getState().addImageLayer(src, width, height);
}

/** Rejects when the project cannot be read. */
export async function loadEditorProject(
  store: EditorStore,
  thumbnail: ThumbnailItem
): Promise<void> {
  const { loadFullImageForId, loadLayerDataForId } = useGalleryStore.getState();
  store.getState().reset();
  store.setState({
    canvasWidth: thumbnail.canvasWidth || 1280,
    canvasHeight: thumbnail.canvasHeight || 720,
  });

  const saved = toPages(await loadLayerDataForId(thumbnail.id));
  if (saved.length > 0) {
    // Files from before pages have no page id
    const pages = saved.map((page) => ({ id: crypto.randomUUID(), ...page }));
    const [{ layers }] = pages;
    store.setState({
      pages,
      activePageIndex: 0,
      layers,
      activeLayerIds: layers.slice(0, 1).map((l) => l.id),
    });
    return;
  }

  const url = await loadFullImageForId(thumbnail.id);
  if (!url) {
    throw new Error("The full image is missing");
  }
  openPlainImage(store, await loadImage(url));
}
