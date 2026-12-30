import { NEW_LAYER } from "@/stores/editor-store/page-layers";
import type { EditorStore, ImageLayer, Layer } from "@/stores/use-editor-store";

/**
 * Applies `updates` to the layer just added (the store's active layer), with
 * no history step of its own, so the add and the placement are one undo step.
 */
export const updateNewLayer = (
  store: EditorStore,
  updates: Partial<Layer>
): void => {
  const state = store.getState();
  const newId = state.activeLayerIds[0];
  if (newId) {
    state.updateLayer(newId, updates);
  }
};

/**
 * The box of a result on top of the image it was made from: same on-canvas
 * width, position, rotation, scale and flip, height from the result's own
 * aspect, centred on the source box.
 */
const boxOver = (
  src: ImageLayer,
  resultWidth: number,
  resultHeight: number
): Partial<ImageLayer> => {
  const newH =
    resultWidth > 0 ? (src.width * resultHeight) / resultWidth : src.height;
  const dy = ((src.height - newH) / 2) * src.scaleY;
  const rad = (src.rotation * Math.PI) / 180;
  return {
    x: src.x - dy * Math.sin(rad),
    y: src.y + dy * Math.cos(rad),
    width: src.width,
    height: newH,
    rotation: src.rotation,
    scaleX: src.scaleX,
    scaleY: src.scaleY,
    ...(src.flipHorizontal ? { flipHorizontal: true } : {}),
    ...(src.flipVertical ? { flipVertical: true } : {}),
  };
};

/**
 * Places the layer just added by addImageLayer (the active layer) on top of
 * the image it was made from. Used for upscale, background removal and AI edit
 * results, which were added at (0,0) at bitmap size (B13). updateLayer pushes
 * no history, so the add and the placement stay one undo step.
 */
export const placeResultOverSource = (
  store: EditorStore,
  source: ImageLayer,
  resultWidth: number,
  resultHeight: number
): void => {
  const state = store.getState();
  const newId = state.activeLayerIds[0];
  if (!newId || newId === source.id) {
    return;
  }
  // Prefer the source's current state (it may have moved while processing)
  const current = state.layers.find((l) => l.id === source.id);
  const src = current?.type === "image" ? current : source;
  state.updateLayer(newId, boxOver(src, resultWidth, resultHeight));
};

/**
 * Adds the result of a long edit over the image it was made from, as one undo
 * step. The user may be on another page by then: the result goes to the page
 * of its source, and the page on screen stays as it is.
 */
export const addResultOverSource = (
  store: EditorStore,
  source: ImageLayer,
  { dataUrl, height, width }: { dataUrl: string; height: number; width: number }
): void => {
  const { activePageIndex, addImageLayer, pages, pushHistory } =
    store.getState();
  const isSource = (l: Layer) => l.id === source.id;
  const pageIndex = pages.findIndex((page) => page.layers.some(isSource));
  if (pageIndex === -1 || pageIndex === activePageIndex) {
    addImageLayer(dataUrl, width, height);
    placeResultOverSource(store, source, width, height);
    return;
  }
  const current = pages[pageIndex].layers.find(isSource);
  const result: ImageLayer = {
    ...NEW_LAYER,
    id: crypto.randomUUID(),
    type: "image",
    name: "Image",
    dataUrl,
    width,
    height,
    cornerRadius: 0,
    ...boxOver(current?.type === "image" ? current : source, width, height),
  };
  pushHistory("Add Image");
  store.setState({
    pages: pages.map((page, i) =>
      i === pageIndex ? { ...page, layers: [...page.layers, result] } : page
    ),
  });
};
