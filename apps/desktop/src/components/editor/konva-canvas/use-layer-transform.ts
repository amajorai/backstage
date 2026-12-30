// Resizing and rotating with the handles around the selection. Konva changes
// the nodes; the layers get the result when the handle is released.
import type Konva from "konva";
import {
  boundsOf,
  textNodeOf,
} from "@/components/editor/konva-canvas/stage-nodes";
import type {
  StageRefs,
  StageView,
} from "@/components/editor/konva-canvas/stage-view";
import { useHeldKeys } from "@/components/editor/konva-canvas/use-held-keys";
import { useTransformCommit } from "@/components/editor/use-transform-commit";
import {
  MIN_LAYER_SIZE,
  NO_SNAP_GUIDES,
  type RotatedBox,
  SNAP_THRESHOLD,
  type SnapGuides,
  snapMovedBox,
  snapResizedBox,
  snapTargets,
} from "@/lib/canvas-snap";
import { DEFAULT_TEXT_WIDTH, minTextBoxWidth } from "@/lib/layer-geometry";
import { isUnscaled, resizedText } from "@/lib/resized-text";
import { useEditorStoreApi } from "@/stores/editor-store-context";
import type { EditorState, Layer, TextLayer } from "@/stores/use-editor-store";

const NO_SCALE = { x: 1, y: 1 };

/** The selected layer, when it is a text and the only one. */
function onlyText({ activeLayerIds, layers }: EditorState): TextLayer | null {
  if (activeLayerIds.length !== 1) {
    return null;
  }
  const layer = layers.find((l) => l.id === activeLayerIds[0]);
  return layer?.type === "text" ? layer : null;
}

/**
 * Turns the stretch of a text into another width or font size at once, so its
 * letters keep their shape during the resize.
 */
function reflowText(node: Konva.Node) {
  const text = textNodeOf(node);
  if (!text) {
    return;
  }
  const { x: scaleX, y: scaleY } = node.scale();
  if (!isUnscaled(scaleY)) {
    // Only the corners change the height
    text.fontSize(Math.max(1, text.fontSize() * scaleX));
  }
  const width = text.width() * scaleX;
  text.width(Math.max(minTextBoxWidth(text.fontSize()), width));
  const background = text.getParent()?.findOne<Konva.Rect>("Rect");
  if (node !== text && background) {
    const padding = -background.x();
    background.size({
      height: text.height() + padding * 2,
      width: text.width() + padding * 2,
    });
  }
  node.scale(NO_SCALE);
}

const placeOf = (node: Konva.Node) => ({
  rotation: node.rotation(),
  x: node.x(),
  y: node.y(),
});

/** What the resize made of a text. */
function textUpdate(layer: TextLayer, node: Konva.Node): Partial<TextLayer> {
  const { x: scaleX, y: scaleY } = node.scale();
  node.scale(NO_SCALE);
  if (!isUnscaled(scaleX)) {
    return { ...placeOf(node), ...resizedText(layer, scaleX, scaleY) };
  }
  // A text on its own was reflowed already
  const text = textNodeOf(node);
  const isSame =
    !text ||
    (text.fontSize() === layer.fontSize &&
      text.width() === (layer.width ?? DEFAULT_TEXT_WIDTH));
  if (isSame) {
    return placeOf(node);
  }
  const fontSize = Math.max(1, Math.round(text.fontSize()));
  const width = Math.max(minTextBoxWidth(fontSize), Math.round(text.width()));
  text.fontSize(fontSize);
  text.width(width);
  return { ...placeOf(node), fontSize, width };
}

const layerUpdate = (layer: Layer, node: Konva.Node): Partial<Layer> =>
  layer.type === "text"
    ? textUpdate(layer, node)
    : { ...placeOf(node), scaleX: node.scaleX(), scaleY: node.scaleY() };

export function useLayerTransform(
  view: StageView,
  refs: StageRefs,
  showGuides: (guides: SnapGuides) => void
) {
  const store = useEditorStoreApi();
  const commit = useTransformCommit(store, refs.transformer);
  const { isAltRef, isShift } = useHeldKeys();

  const targets = () => {
    const { activeLayerIds, layers, userGuides } = store.getState();
    return snapTargets({ activeLayerIds, layers, size: view, userGuides });
  };

  /** Boxes here are in stage pixels, as Konva gives them. */
  const boundBoxFunc = (before: RotatedBox, after: RotatedBox): RotatedBox => {
    const { offsetX, offsetY, scale } = view;
    const text = onlyText(store.getState());
    const { h, v } = targets();
    return snapResizedBox(before, after, {
      isFromCenter: isAltRef.current,
      minWidth: text ? minTextBoxWidth(text.fontSize) * scale : MIN_LAYER_SIZE,
      points: {
        h: h.map(({ pos }) => pos * scale + offsetY),
        v: v.map(({ pos }) => pos * scale + offsetX),
      },
      threshold: SNAP_THRESHOLD / view.cssZoom,
    });
  };

  const onTransform = () => {
    const nodes = refs.transformer.current?.nodes() ?? [];
    const first = nodes[0];
    if (!first) {
      return;
    }
    if (onlyText(store.getState())) {
      reflowText(first);
    }
    // The resize snapped already: show the lines it is on now
    const { guides } = snapMovedBox(boundsOf(nodes), targets(), view.screenInv);
    showGuides(guides);
  };

  const onTransformEnd = () => {
    showGuides(NO_SNAP_GUIDES);
    commit.end();
    const { layers, updateLayersMap } = store.getState();
    const updates: Record<string, Partial<Layer>> = {};
    for (const node of refs.transformer.current?.nodes() ?? []) {
      const layer = layers.find((l) => l.id === node.id());
      if (layer) {
        updates[layer.id] = layerUpdate(layer, node);
      }
    }
    updateLayersMap(updates);
  };

  return {
    boundBoxFunc,
    isShift,
    onTransform,
    onTransformEnd,
    onTransformStart: commit.start,
  };
}
