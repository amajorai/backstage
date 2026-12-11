import type { AlignEdge, LayerMoves } from "@/lib/layer-geometry";
import type { EditorState, Layer, Page } from "@/stores/use-editor-store";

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

type ShapeLayerArgs = Parameters<EditorState["addShapeLayer"]>;

const SHAPE_NAMES: Record<string, string> = {
  rect: "Rectangle",
  ellipse: "Ellipse",
  star: "Star",
};

const POLYGON_NAMES: Record<number, string> = {
  3: "Triangle",
  4: "Diamond",
  5: "Pentagon",
  6: "Hexagon",
  8: "Octagon",
};

/**
 * Put a layer just after the last child of a group, or right after the group
 * header when it has no children. Appends when the group is not found.
 */
export function insertIntoGroup(
  layers: Layer[],
  layer: Layer,
  groupId: string
) {
  let insertAt = -1;
  for (let i = 0; i < layers.length; i++) {
    if (layers[i].id === groupId || layers[i].groupId === groupId) {
      insertAt = i + 1;
    }
  }
  if (insertAt === -1) {
    layers.push(layer);
  } else {
    layers.splice(insertAt, 0, layer);
  }
}

/** Layer name for a new shape: the caller's name, else one from its kind. */
export function defaultShapeName(
  shapeType: ShapeLayerArgs[0],
  options: ShapeLayerArgs[1]
): string {
  if (options?.name) {
    return options.name;
  }
  const named = SHAPE_NAMES[shapeType];
  if (named) {
    return named;
  }
  const sides = options?.sides ?? 6;
  return POLYGON_NAMES[sides] ?? `Polygon ${sides}`;
}
