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
 * Places the layer just added by addImageLayer (the active layer) on top of
 * the image it was made from: same on-canvas width, position, rotation, scale
 * and flip, height from the result's own aspect, centred on the source box.
 * Used for upscale, background removal and AI edit results, which were added
 * at (0,0) at bitmap size (B13). updateLayer pushes no history, so the add and
 * the placement stay one undo step.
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
  const newW = src.width;
  const newH =
    resultWidth > 0 ? (src.width * resultHeight) / resultWidth : src.height;
  const dy = ((src.height - newH) / 2) * src.scaleY;
  const rad = (src.rotation * Math.PI) / 180;
  state.updateLayer(newId, {
    x: src.x - dy * Math.sin(rad),
    y: src.y + dy * Math.cos(rad),
    width: newW,
    height: newH,
    rotation: src.rotation,
    scaleX: src.scaleX,
    scaleY: src.scaleY,
    ...(src.flipHorizontal ? { flipHorizontal: true } : {}),
    ...(src.flipVertical ? { flipVertical: true } : {}),
  });
};
