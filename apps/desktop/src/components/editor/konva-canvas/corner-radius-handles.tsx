import type Konva from "konva";
import { useEffect, useRef } from "react";
import { Circle, Group } from "react-konva";
import { layerNode } from "@/components/editor/konva-canvas/stage-nodes";
import {
  OVERLAY,
  type StageRefs,
  type StageView,
  setCursor,
  UI_COLOR,
} from "@/components/editor/konva-canvas/stage-view";
import type { Point } from "@/lib/paint-stroke";
import {
  useEditorStore,
  useEditorStoreApi,
} from "@/stores/editor-store-context";
import type {
  AnimatedImageLayer,
  EditorState,
  ImageLayer,
} from "@/stores/use-editor-store";

type Picture = AnimatedImageLayer | ImageLayer;

/** In the order of a layer's four corner radii. */
const CORNERS = [
  { cursor: "nwse-resize", isBottom: false, isRight: false },
  { cursor: "nesw-resize", isBottom: false, isRight: true },
  { cursor: "nwse-resize", isBottom: true, isRight: true },
  { cursor: "nesw-resize", isBottom: true, isRight: false },
] as const;
type Corner = (typeof CORNERS)[number];

/** The selected picture, when it is the only one. */
function onlyPicture(state: EditorState): Picture | null {
  if (state.activeTool !== "select" || state.activeLayerIds.length !== 1) {
    return null;
  }
  const layer = state.layers.find((l) => l.id === state.activeLayerIds[0]);
  const isPicture = layer?.type === "image" || layer?.type === "animated-image";
  return isPicture && layer.visible ? layer : null;
}

/** On the diagonal from the corner, at least `inset` away from it. */
const handlePlace = (
  { height, width }: Picture,
  { isBottom, isRight }: Corner,
  inset: number
): Point => ({
  x: isRight ? width - inset : inset,
  y: isBottom ? height - inset : inset,
});

const maxRadius = ({ height, width }: Picture): number =>
  Math.min(width, height) / 2;

/** The radius for a handle that was dragged to `x`, `y`. */
function radiusAt(
  layer: Picture,
  { isBottom, isRight }: Corner,
  { x, y }: Point
): number {
  const across = isRight ? layer.width - x : x;
  const down = isBottom ? layer.height - y : y;
  return Math.max(0, Math.min(across, down, maxRadius(layer)));
}

function Handles({
  layer,
  refs,
  view,
}: {
  layer: Picture;
  refs: StageRefs;
  view: StageView;
}) {
  const store = useEditorStoreApi();
  const groupRef = useRef<Konva.Group>(null);

  // Follows the picture, also while it is dragged or resized
  useEffect(() => {
    const node = layerNode(refs, layer.id);
    const follow = () => {
      if (node) {
        groupRef.current?.setAttrs({
          rotation: node.rotation(),
          scaleX: node.scaleX(),
          scaleY: node.scaleY(),
          x: node.x(),
          y: node.y(),
        });
      }
    };
    follow();
    node?.on("dragmove.corners transform.corners", follow);
    return () => {
      node?.off("dragmove.corners transform.corners", follow);
    };
  });

  const { cornerRadius } = layer;
  const radii =
    typeof cornerRadius === "number"
      ? CORNERS.map(() => cornerRadius)
      : cornerRadius;
  // The group is as large as the picture, the handles are not
  const layerScale = Math.sqrt(Math.abs(layer.scaleX * layer.scaleY)) || 1;
  const pixel = view.screenInv / layerScale;
  const placeFor = (corner: Corner, radius: number) =>
    handlePlace(layer, corner, Math.max(radius, 14 * pixel));

  const onDrag = (corner: Corner, index: number, node: Konva.Node) => {
    const radius = radiusAt(layer, corner, node.position());
    node.position(placeFor(corner, radius));
    const next =
      typeof cornerRadius === "number"
        ? radius
        : (cornerRadius.map((old, i) =>
            i === index ? radius : old
          ) as typeof cornerRadius);
    store.getState().updateLayer(layer.id, { cornerRadius: next });
  };

  return (
    <Group name={OVERLAY} ref={groupRef}>
      {CORNERS.map((corner, i) => (
        <Circle
          {...placeFor(corner, Math.min(radii[i] ?? 0, maxRadius(layer)))}
          draggable
          fill="#fff"
          hitStrokeWidth={0}
          key={`${corner.isBottom}-${corner.isRight}`}
          onDragMove={({ target }) => onDrag(corner, i, target)}
          onMouseEnter={() => setCursor(refs, corner.cursor)}
          onMouseLeave={() => setCursor(refs, "default")}
          radius={5 * pixel}
          stroke={UI_COLOR}
          strokeScaleEnabled={false}
          strokeWidth={1.5 / view.cssZoom}
        />
      ))}
    </Group>
  );
}

/** The dots in the corners of a picture that make them round. */
export function CornerRadiusHandles({
  refs,
  view,
}: {
  refs: StageRefs;
  view: StageView;
}) {
  const layer = useEditorStore(onlyPicture);
  return layer && <Handles layer={layer} refs={refs} view={view} />;
}
