// The brush and the eraser: strokes go into the selected image or drawing, or
// become a new layer.
import { toast } from "@yusufceng1z/ding-react";
import type Konva from "konva";
import { type RefObject, useRef, useState } from "react";
import { decodedImage } from "@/components/editor/konva-canvas/cached-image";
import type {
  Gesture,
  StageRefs,
  StageView,
} from "@/components/editor/konva-canvas/stage-view";
import { withGroupLocks } from "@/lib/group-locks";
import {
  drawStroke,
  layerSurface,
  newSurface,
  type PaintSurface,
  type Point,
  surfacePoint,
  surfaceRadius,
} from "@/lib/paint-stroke";
import { useEditorStoreApi } from "@/stores/editor-store-context";
import type {
  DrawLayer,
  EditorState,
  ImageLayer,
} from "@/stores/use-editor-store";

function paintableLayer(state: EditorState): DrawLayer | ImageLayer | null {
  const layer = withGroupLocks(state.layers).find(
    (l) => l.id === state.activeLayerIds[0]
  );
  if (!layer || layer.locked) {
    return null;
  }
  return layer.type === "image" || layer.type === "draw" ? layer : null;
}

export interface PaintTool {
  previewRef: RefObject<Konva.Image | null>;
  start: (point: Point) => Gesture | null;
  /** What is painted on now, shown in place of the layer it belongs to. */
  surface: PaintSurface | null;
}

export function usePaintTool(view: StageView, refs: StageRefs): PaintTool {
  const store = useEditorStoreApi();
  const previewRef = useRef<Konva.Image>(null);
  const [surface, setSurface] = useState<PaintSurface | null>(null);

  const pickSurface = (): PaintSurface | null => {
    const state = store.getState();
    const layer = paintableLayer(state);
    if (!layer) {
      return state.activeTool === "eraser" ? null : newSurface(view);
    }
    const img = decodedImage(refs.imageCache, layer.dataUrl);
    if (!img) {
      // Painting now would replace the picture with an empty one
      toast.info("Image is still loading, try again");
      return null;
    }
    return layerSurface(layer, img);
  };

  const commit = ({ canvas, height, layerId, width }: PaintSurface) => {
    const state = store.getState();
    const dataUrl = canvas.toDataURL("image/png");
    if (layerId) {
      state.pushHistory("Draw");
      state.updateLayer(layerId, { dataUrl });
    } else {
      state.addDrawLayer(dataUrl, width, height);
    }
  };

  const start = (point: Point): Gesture | null => {
    const target = pickSurface();
    const ctx = target?.canvas.getContext("2d");
    if (!(target && ctx)) {
      return null;
    }
    const isEraser = store.getState().activeTool === "eraser";
    let from: Point | null = null;
    const paintTo = (next: Point) => {
      const { brushColor, brushOpacity, brushSize } = store.getState();
      const to = surfacePoint(next, target);
      drawStroke(ctx, {
        color: brushColor,
        from,
        isEraser,
        opacity: brushOpacity,
        radius: surfaceRadius(brushSize, target),
        to,
      });
      from = to;
      previewRef.current?.getLayer()?.batchDraw();
    };
    paintTo(point);
    setSurface(target);
    return {
      end: () => {
        commit(target);
        setSurface(null);
        return true;
      },
      move: paintTo,
    };
  };

  return { previewRef, start, surface };
}
