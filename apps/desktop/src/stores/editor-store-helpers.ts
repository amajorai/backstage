import type { AlignEdge, LayerMoves } from "@/lib/layer-geometry";
import type { Layer, Page } from "@/stores/use-editor-store";

// Pure helpers of the editor store: no state, no store access.

// Selection after undo/redo/jump: drop ids of layers that do not exist in the
// restored page, so panels and shortcuts never target a missing layer (B4)
export const keepExistingLayerIds = (
  ids: string[],
  layers: Layer[]
): string[] => {
  const existing = new Set(layers.map((l) => l.id));
  return ids.filter((id) => existing.has(id));
};

const ALIGN_LABELS: Record<AlignEdge, string> = {
  left: "Align Left",
  center: "Align Center",
  right: "Align Right",
  top: "Align Top",
  middle: "Align Middle",
  bottom: "Align Bottom",
};

export const alignLabel = (edges: AlignEdge[]): string => {
  const isCentreBoth =
    edges.length === 2 && edges.includes("center") && edges.includes("middle");
  if (isCentreBoth) {
    return "Center";
  }
  return edges.length === 1 ? ALIGN_LABELS[edges[0]] : "Align";
};

/** Pages with x/y replaced for the moved layers of the active page. */
export const pagesWithMoves = (
  pages: Page[],
  activePageIndex: number,
  moves: LayerMoves
): Page[] => {
  const newPages = [...pages];
  const page = newPages[activePageIndex];
  newPages[activePageIndex] = {
    ...page,
    layers: page.layers.map((l) => {
      const to = moves.get(l.id);
      return to ? ({ ...l, x: to.x, y: to.y } as Layer) : l;
    }),
  };
  return newPages;
};
