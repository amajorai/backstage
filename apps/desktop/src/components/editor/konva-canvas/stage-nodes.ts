// Finds layers on the stage and measures them as they are drawn now, also in
// the middle of a drag.
import type Konva from "konva";
import {
  OVERLAY,
  type StageEvent,
  type StageRefs,
} from "@/components/editor/konva-canvas/stage-view";
import type { Box } from "@/lib/canvas-snap";
import type { Point } from "@/lib/paint-stroke";

/** The drawn layer; undefined for a hidden layer and for a group. */
export const layerNode = (
  refs: StageRefs,
  layerId: string
): Konva.Node | undefined => refs.stage.current?.findOne(`#${layerId}`);

export const layerNodes = (
  refs: StageRefs,
  layerIds: readonly string[]
): Konva.Node[] => layerIds.flatMap((id) => layerNode(refs, id) ?? []);

/** The box around nodes, in canvas units, without their shadows. */
export function boundsOf(nodes: readonly Konva.Node[]): Box {
  const boxes = nodes.map((node) =>
    node.getClientRect({
      relativeTo: node.getLayer() ?? undefined,
      skipShadow: true,
    })
  );
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return {
    height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
    width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
    x,
    y,
  };
}

export const isInside = (point: Point, box: Box): boolean =>
  point.x >= box.x &&
  point.x <= box.x + box.width &&
  point.y >= box.y &&
  point.y <= box.y + box.height;

/** Whether one of the layers is under the point, maybe below another layer. */
export const isOverLayer = (
  refs: StageRefs,
  layerIds: readonly string[],
  point: Point
): boolean =>
  layerNodes(refs, layerIds).some((node) => isInside(point, boundsOf([node])));

/** The layer an event is for; null when it is for none. */
export function layerIdOf({ target }: StageEvent): string | null {
  let node: Konva.Node | null = target;
  while (node) {
    if (node.id()) {
      return node.id();
    }
    node = node.getParent();
  }
  return null;
}

/** Whether an event is for a guide, a handle or an outline. */
export const isOnOverlay = ({ target }: StageEvent): boolean =>
  Boolean(target.findAncestor(`.${OVERLAY}`, true));

/** The text itself: a text with a background is drawn as a group. */
export function textNodeOf(node: Konva.Node): Konva.Text | undefined {
  return node.getClassName() === "Text"
    ? (node as Konva.Text)
    : (node as Konva.Group).findOne<Konva.Text>("Text");
}

/** Whether a click adds to what is selected. */
export const isAdditive = ({ evt }: StageEvent): boolean =>
  evt.shiftKey || evt.ctrlKey || evt.metaKey;
