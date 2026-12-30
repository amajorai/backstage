// Changing the layers of the page on screen.
import type {
  EditorGet,
  EditorSet,
  EditorState,
  Layer,
  ShapeLayer,
} from "@/stores/editor-store/types";

/** The layers of the page on screen. */
export const pageLayers = (get: EditorGet): Layer[] => {
  const { activePageIndex, pages } = get();
  return pages[activePageIndex].layers;
};

/** Puts new layers on the page on screen; adds no undo step. */
export function setPageLayers(
  set: EditorSet,
  get: EditorGet,
  layers: Layer[],
  changes: Partial<EditorState> = {}
): void {
  const { activePageIndex, pages } = get();
  const newPages = [...pages];
  newPages[activePageIndex] = { ...newPages[activePageIndex], layers };
  set({ pages: newPages, layers, ...changes });
}

/** Where a new layer starts: visible, not locked, not turned or scaled. */
export const NEW_LAYER = {
  visible: true,
  locked: false,
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
};

/** The white, locked rectangle a new page starts with. */
export const newBackground = (width: number, height: number): ShapeLayer => ({
  ...NEW_LAYER,
  id: crypto.randomUUID(),
  type: "shape",
  shapeType: "rect",
  name: "Background",
  locked: true,
  width,
  height,
  fill: "#ffffff",
  stroke: "",
  strokeWidth: 0,
  cornerRadius: 0,
});
