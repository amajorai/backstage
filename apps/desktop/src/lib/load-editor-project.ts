// Fills an image tab's store with the project it opens.
import { toPages } from "@/lib/export-source";
import { loadImage } from "@/lib/load-image";
import type { StoredPages } from "@/lib/revision-storage";
import { readLayerFile } from "@/lib/thumbnail-storage";
import { holdsProject, setHoldsProject } from "@/stores/editor-store-registry";
import type { EditorStore, Layer, Page } from "@/stores/use-editor-store";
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
  // Opening it is no edit: undo would take the picture off the canvas
  store.setState({ historyIndex: -1, historyPast: [] });
}

async function fillStore(
  store: EditorStore,
  thumbnail: ThumbnailItem
): Promise<void> {
  store.getState().reset();
  store.setState({
    canvasWidth: thumbnail.canvasWidth || 1280,
    canvasHeight: thumbnail.canvasHeight || 720,
  });

  const file = await readLayerFile(thumbnail.id);
  const saved = toPages((file?.layers ?? null) as Layer[] | Page[] | null);
  if (saved.length > 0) {
    // Files from before pages have no page id
    const pages = saved.map((page) => ({ id: crypto.randomUUID(), ...page }));
    const [{ layers }] = pages;
    store.setState({
      pages,
      activePageIndex: 0,
      layers,
      activeLayerIds: layers.slice(0, 1).map((l) => l.id),
      ...(file?.userGuides ? { userGuides: file.userGuides } : {}),
    });
    return;
  }

  const url = await useGalleryStore.getState().loadFullImageForId(thumbnail.id);
  if (!url) {
    throw new Error("The full image is missing");
  }
  openPlainImage(store, await loadImage(url));
}

/**
 * Rejects when the project cannot be read. The store then keeps an empty
 * canvas and `holdsProject` stays false, so nothing saves it.
 */
export async function loadEditorProject(
  store: EditorStore,
  thumbnail: ThumbnailItem
): Promise<void> {
  setHoldsProject(store, false);
  await fillStore(store, thumbnail);
  setHoldsProject(store, true);
}

/**
 * Puts other pages of the project (a revision, recovered work) in the editor,
 * on the canvas size they were made on, as one undoable step that also marks
 * the project unsaved. Files from 2.0.25 and older have no canvas size: their
 * pages come on the canvas as it is. When the project itself could not be read
 * there is nothing to go back to: undo would bring the empty canvas.
 */
export function replacePages(
  store: EditorStore,
  { canvasHeight, canvasWidth, pages }: StoredPages,
  label: string
): void {
  // Push first, so the history entry holds the state being replaced, with its
  // canvas size
  store.getState().pushHistory(label);
  store.setState({
    pages,
    layers: pages[0]?.layers ?? [],
    activePageIndex: 0,
    activeLayerIds: [],
    ...(canvasWidth && canvasHeight ? { canvasHeight, canvasWidth } : {}),
    ...(holdsProject(store) ? {} : { historyPast: [] }),
  });
  setHoldsProject(store, true);
}
