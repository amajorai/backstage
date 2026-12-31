// The canvas of the image editor: draws the picture with Konva, and brings
// the tools together that work on it.
import type Konva from "konva";
import { useCallback, useMemo, useState } from "react";
import { Group, Layer, Rect, Stage } from "react-konva";
import { useAiEdits } from "@/components/editor/image-editor/use-ai-edits";
import { BrushCursor } from "@/components/editor/konva-canvas/brush-cursor";
import {
  CanvasContextMenu,
  type MenuPlace,
} from "@/components/editor/konva-canvas/canvas-context-menu";
import {
  CanvasGrid,
  SnapLines,
  UserGuides,
} from "@/components/editor/konva-canvas/canvas-guides";
import { CanvasHint } from "@/components/editor/konva-canvas/canvas-hint";
import { CanvasLayers } from "@/components/editor/konva-canvas/canvas-layers";
import { CornerRadiusHandles } from "@/components/editor/konva-canvas/corner-radius-handles";
import { CropOverlay } from "@/components/editor/konva-canvas/crop-overlay";
import { MarchingAnts } from "@/components/editor/konva-canvas/marching-ants";
import {
  NewGuide,
  type StartGuideRef,
} from "@/components/editor/konva-canvas/new-guide";
import { PaintPreview } from "@/components/editor/konva-canvas/paint-preview";
import { SelectionHandles } from "@/components/editor/konva-canvas/selection-handles";
import { layerIdOf } from "@/components/editor/konva-canvas/stage-nodes";
import {
  OVERLAY,
  type StageView,
  toCanvasPoint,
  UI_COLOR,
  useStageRefs,
  workspacePoint,
} from "@/components/editor/konva-canvas/stage-view";
import { TextEditBox } from "@/components/editor/konva-canvas/text-edit-box";
import { useCanvasPaste } from "@/components/editor/konva-canvas/use-canvas-paste";
import { useCanvasShortcuts } from "@/components/editor/konva-canvas/use-canvas-shortcuts";
import {
  type ExportRef,
  useCanvasUpkeep,
} from "@/components/editor/konva-canvas/use-canvas-upkeep";
import { useCropTool } from "@/components/editor/konva-canvas/use-crop-tool";
import { useLayerDrag } from "@/components/editor/konva-canvas/use-layer-drag";
import { useMagicSelect } from "@/components/editor/konva-canvas/use-magic-select";
import { usePaintTool } from "@/components/editor/konva-canvas/use-paint-tool";
import { useSelectionBox } from "@/components/editor/konva-canvas/use-selection-box";
import { useSnapGuides } from "@/components/editor/konva-canvas/use-snap-guides";
import { useStagePointer } from "@/components/editor/konva-canvas/use-stage-pointer";
import { withGroupLocks } from "@/lib/group-locks";
import type { Point } from "@/lib/paint-stroke";
import {
  useEditorStore,
  useEditorStoreApi,
} from "@/stores/editor-store-context";

const SELECTION_FILL = "oklch(0.685 0.169 237.323 / 0.15)";

interface KonvaCanvasProps {
  /** Zoom by CSS on an element around the canvas, on top of `scale`. */
  cssZoom?: number;
  height: number;
  isDark?: boolean;
  onExportRef?: ExportRef;
  /** Moves the canvas from the middle of the workspace, in pixels. */
  panOffset?: Point;
  scale?: number;
  showGrid?: boolean;
  startPendingGuideRef?: StartGuideRef;
  width: number;
  workspaceHeight: number;
  workspaceWidth: number;
}

function useStageView({
  cssZoom = 1,
  height,
  panOffset,
  scale = 1,
  width,
  workspaceHeight,
  workspaceWidth,
}: KonvaCanvasProps): StageView {
  const offsetX = (workspaceWidth - width * scale) / 2 + (panOffset?.x ?? 0);
  const offsetY = (workspaceHeight - height * scale) / 2 + (panOffset?.y ?? 0);
  return useMemo(
    () => ({
      cssZoom,
      height,
      offsetX,
      offsetY,
      scale,
      screenInv: 1 / scale / cssZoom,
      width,
      workspaceHeight,
      workspaceWidth,
    }),
    [
      cssZoom,
      height,
      offsetX,
      offsetY,
      scale,
      width,
      workspaceHeight,
      workspaceWidth,
    ]
  );
}

export function KonvaCanvas(props: KonvaCanvasProps) {
  const { isDark = true, onExportRef, showGrid, startPendingGuideRef } = props;
  const view = useStageView(props);
  const { height, offsetX, offsetY, scale, width } = view;
  const { workspaceHeight, workspaceWidth } = view;
  const refs = useStageRefs();
  const store = useEditorStoreApi();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuPlace | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const editedLayer = useEditorStore((s) =>
    s.layers.find((l) => l.id === editingId)
  );
  const isEditingText = editedLayer?.type === "text";

  const { guides, showGuides } = useSnapGuides();
  const { isUnder, startUnder, ...dragHandlers } = useLayerDrag(
    view,
    refs,
    showGuides
  );
  const paint = usePaintTool(view, refs);
  const magic = useMagicSelect(refs);
  const crop = useCropTool(refs);
  const selectionBox = useSelectionBox(view, refs);
  const { removeBackground } = useAiEdits();
  const paste = useCanvasPaste();
  useCanvasShortcuts(paste);
  useCanvasUpkeep(view, refs, onExportRef);
  const pointerHandlers = useStagePointer(view, refs, {
    drag: { isUnder, startUnder },
    isEditingText,
    magic,
    paint,
    selectionBox,
  });

  const editText = (layerId: string) => {
    const { layers, setActiveLayers } = store.getState();
    setActiveLayers([layerId]);
    if (!withGroupLocks(layers).find((l) => l.id === layerId)?.locked) {
      setEditingId(layerId);
    }
  };

  const openMenu = (e: Konva.KonvaEventObject<PointerEvent>) => {
    e.evt.preventDefault();
    const place = workspacePoint(refs, e.evt, view.cssZoom);
    if (!place) {
      return;
    }
    const layerId = layerIdOf(e);
    const { activeLayerIds, setActiveLayers } = store.getState();
    if (layerId && !activeLayerIds.includes(layerId)) {
      setActiveLayers([layerId]);
    }
    setMenu({ ...place, at: toCanvasPoint(view, place), layerId });
  };

  return (
    <div
      className="relative overflow-visible"
      ref={refs.container}
      style={{ height: workspaceHeight, width: workspaceWidth }}
    >
      <Stage
        {...pointerHandlers}
        className="absolute top-0 left-0 bg-transparent"
        height={workspaceHeight}
        onContextMenu={openMenu}
        ref={refs.stage}
        width={workspaceWidth}
      >
        <Layer scaleX={scale} scaleY={scale} x={offsetX} y={offsetY}>
          <Rect
            fill={isDark ? "#171717" : "#e5e5e5"}
            height={workspaceHeight / scale}
            listening={false}
            width={workspaceWidth / scale}
            x={-offsetX / scale}
            y={-offsetY / scale}
          />
          <Group clipHeight={height} clipWidth={width} clipX={0} clipY={0}>
            <Rect
              fill={isDark ? "#262626" : "#d4d4d4"}
              height={height}
              listening={false}
              width={width}
            />
            {showGrid && <CanvasGrid view={view} />}
            <CanvasLayers
              drag={dragHandlers}
              editingId={editingId}
              onEditText={editText}
              paintedId={paint.surface?.layerId ?? null}
              refs={refs}
            />
            {paint.surface && (
              <PaintPreview
                nodeRef={paint.previewRef}
                surface={paint.surface}
              />
            )}
          </Group>
          <UserGuides refs={refs} view={view} />
          {selectionBox.box && (
            <Rect
              {...selectionBox.box}
              fill={SELECTION_FILL}
              listening={false}
              name={OVERLAY}
              stroke={UI_COLOR}
              strokeWidth={view.screenInv}
            />
          )}
          <SnapLines guides={guides} view={view} />
          {crop.layer && (
            <CropOverlay
              cropRef={crop.cropRef}
              key={crop.layer.id}
              layer={crop.layer}
              view={view}
            />
          )}
          <SelectionHandles
            isEditingText={isEditingText}
            refs={refs}
            showGuides={showGuides}
            view={view}
          />
          <CornerRadiusHandles refs={refs} view={view} />
        </Layer>
      </Stage>
      {isEditingText && (
        <TextEditBox
          key={editedLayer.id}
          layer={editedLayer}
          onDone={() => setEditingId(null)}
          view={view}
        />
      )}
      <NewGuide refs={refs} startRef={startPendingGuideRef} view={view} />
      {crop.layer && <CanvasHint>Enter to apply · Esc to cancel</CanvasHint>}
      <BrushCursor refs={refs} view={view} />
      {(magic.lasso || magic.selection) && (
        <MarchingAnts
          lasso={magic.lasso}
          selection={magic.selection}
          view={view}
        />
      )}
      {magic.selection && (
        <CanvasHint>Delete to erase · Esc to clear</CanvasHint>
      )}
      {menu && (
        <CanvasContextMenu
          onClose={closeMenu}
          onPaste={paste}
          onRemoveBackground={removeBackground}
          place={menu}
        />
      )}
    </div>
  );
}
