import type Konva from "konva";
import { useEffect } from "react";
import { Rect, Transformer } from "react-konva";
import { layerNodes } from "@/components/editor/konva-canvas/stage-nodes";
import {
  handleStyle,
  OVERLAY,
  type StageRefs,
  type StageView,
  UI_COLOR,
} from "@/components/editor/konva-canvas/stage-view";
import { useLayerTransform } from "@/components/editor/konva-canvas/use-layer-transform";
import type { SnapGuides } from "@/lib/canvas-snap";
import { movableIds } from "@/lib/drag-commit";
import { withGroupLocks } from "@/lib/group-locks";
import { getLocalBox, getRenderScale } from "@/lib/layer-geometry";
import { measureTextLayer } from "@/lib/text-measure";
import { useEditorStore } from "@/stores/editor-store-context";
import type { Layer } from "@/stores/use-editor-store";

const EVERY_15_DEGREES = Array.from({ length: 24 }, (_, i) => i * 15);
const FREE_ROTATION: number[] = [];
const NO_LAYERS: Layer[] = [];

/** A text has no height of its own to drag. */
const TEXT_ANCHORS = [
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
  "middle-left",
  "middle-right",
];

const isSameNodes = (a: Konva.Node[], b: Konva.Node[]): boolean =>
  a.length === b.length && a.every((node, i) => node === b[i]);

/** Around one layer of a selection of several, or around a locked layer. */
function LayerOutline({ layer, view }: { layer: Layer; view: StageView }) {
  const box = getLocalBox(layer, measureTextLayer);
  if (!(box && layer.visible)) {
    return null;
  }
  const { sx, sy } = getRenderScale(layer);
  return (
    <Rect
      height={box.height}
      listening={false}
      name={OVERLAY}
      offsetX={-box.x}
      offsetY={-box.y}
      rotation={layer.rotation}
      scaleX={sx}
      scaleY={sy}
      stroke={UI_COLOR}
      strokeScaleEnabled={false}
      strokeWidth={1.5 / view.cssZoom}
      width={box.width}
      x={layer.x}
      y={layer.y}
    />
  );
}

/** The handles to resize and rotate what is selected. */
export function SelectionHandles({
  isEditingText,
  refs,
  showGuides,
  view,
}: {
  isEditingText: boolean;
  refs: StageRefs;
  showGuides: (guides: SnapGuides) => void;
  view: StageView;
}) {
  const ownLayers = useEditorStore((s) => s.layers);
  const layers = withGroupLocks(ownLayers);
  const activeLayerIds = useEditorStore((s) => s.activeLayerIds);
  const isShown =
    useEditorStore((s) => s.activeTool === "select") && !isEditingText;
  const { isShift, ...handlers } = useLayerTransform(view, refs, showGuides);
  const selected = isShown
    ? layers.filter((l) => activeLayerIds.includes(l.id))
    : NO_LAYERS;

  // A locked layer has an outline and no handles, also in a selection of
  // several: the handles would move and resize it with the others
  const movable = selected.filter((l) => !l.locked);
  const outlined =
    selected.length > 1 ? selected : selected.filter((l) => l.locked);

  // After every render: a layer can be drawn by another node than before
  useEffect(() => {
    const transformer = refs.transformer.current;
    if (!transformer) {
      return;
    }
    const nodes = isShown
      ? layerNodes(refs, movableIds(layers, activeLayerIds))
      : [];
    if (isSameNodes(nodes, transformer.nodes())) {
      transformer.forceUpdate();
    } else {
      transformer.nodes(nodes);
    }
  });

  const isAllText =
    movable.length > 0 && movable.every((l) => l.type === "text");
  return (
    <>
      {outlined.map((layer) => (
        <LayerOutline key={layer.id} layer={layer} view={view} />
      ))}
      <Transformer
        {...handleStyle(view.cssZoom)}
        {...handlers}
        borderEnabled={selected.length <= 1}
        enabledAnchors={isAllText ? TEXT_ANCHORS : undefined}
        name={OVERLAY}
        ref={refs.transformer}
        rotateAnchorOffset={28}
        rotationSnaps={isShift ? EVERY_15_DEGREES : FREE_ROTATION}
        rotationSnapTolerance={isShift ? 8 : 5}
      />
    </>
  );
}
