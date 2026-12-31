import type { StageRefs } from "@/components/editor/konva-canvas/stage-view";
import {
  renderDrawLayer,
  renderShapeLayer,
  renderSvgLayer,
} from "@/components/editor/layer-renderers";
import {
  renderAnimatedImageLayer,
  renderImageLayer,
} from "@/components/editor/layer-renderers/image-layer";
import type { LayerRenderProps } from "@/components/editor/layer-renderers/shared";
import { renderTextLayer } from "@/components/editor/layer-renderers/text-layer";
import { withGroupLocks } from "@/lib/group-locks";
import {
  useEditorStore,
  useEditorStoreApi,
} from "@/stores/editor-store-context";
import type { Layer } from "@/stores/use-editor-store";

type DragHandlers = Pick<
  LayerRenderProps,
  "onDragEnd" | "onDragMove" | "onDragStart"
>;

/** The Transformer around the selection handles resizing, not each layer. */
const byTransformer = () => undefined;

function renderLayer(props: LayerRenderProps) {
  const { layer } = props;
  switch (layer.type) {
    case "image":
      return renderImageLayer({ ...props, layer });
    case "animated-image":
      return renderAnimatedImageLayer({ ...props, layer });
    case "text":
      return renderTextLayer({ ...props, layer });
    case "shape":
      return renderShapeLayer({ ...props, layer });
    case "draw":
      return renderDrawLayer({ ...props, layer });
    case "svg":
      return renderSvgLayer({ ...props, layer });
    default:
      return null;
  }
}

function visibleLayers(layers: readonly Layer[]): Layer[] {
  const byId = new Map(layers.map((l) => [l.id, l]));
  const isShown = (layer: Layer): boolean => {
    const group = layer.groupId ? byId.get(layer.groupId) : undefined;
    return layer.visible && (!group || isShown(group));
  };
  return layers.filter(isShown);
}

/** The layers of the picture, from back to front. */
export function CanvasLayers({
  drag,
  editingId,
  onEditText,
  paintedId,
  refs,
}: {
  drag: DragHandlers;
  /** The text in the edit box, which takes its place. */
  editingId: string | null;
  onEditText: (layerId: string) => void;
  /** The layer that is painted on, drawn by the paint preview. */
  paintedId: string | null;
  refs: StageRefs;
}) {
  const store = useEditorStoreApi();
  const layers = useEditorStore((s) => s.layers);
  const activeLayerIds = useEditorStore((s) => s.activeLayerIds);
  const activeTool = useEditorStore((s) => s.activeTool);

  return visibleLayers(withGroupLocks(layers)).map((layer) =>
    layer.id === paintedId
      ? null
      : renderLayer({
          ...drag,
          activeTool,
          imageCache: refs.imageCache,
          isActive: activeLayerIds.includes(layer.id),
          layer: layer.id === editingId ? { ...layer, opacity: 0 } : layer,
          onDblClick: onEditText,
          onSelect: (id) => store.getState().setActiveLayers([id]),
          onTransformEnd: byTransformer,
          onTransformStart: byTransformer,
        })
  );
}
