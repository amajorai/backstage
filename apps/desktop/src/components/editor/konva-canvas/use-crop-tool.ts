// The crop tool: which image it crops, and what Enter and Escape do.
import { toast } from "@yusufceng1z/ding-react";
import { useEffect, useRef } from "react";
import { cachedImage } from "@/components/editor/konva-canvas/cached-image";
import type { StageRefs } from "@/components/editor/konva-canvas/stage-view";
import { useCanvasKeys } from "@/components/editor/konva-canvas/use-canvas-keys";
import type { Box } from "@/lib/canvas-snap";
import { croppedLayer } from "@/lib/crop-layer";
import {
  useEditorStore,
  useEditorStoreApi,
} from "@/stores/editor-store-context";
import type { EditorState, ImageLayer } from "@/stores/use-editor-store";

const croppable = (state: EditorState): ImageLayer | null => {
  if (state.activeTool !== "crop") {
    return null;
  }
  const active = state.layers.find(
    (l) => l.type === "image" && state.activeLayerIds.includes(l.id)
  );
  return active?.type === "image" ? active : null;
};

export function useCropTool(refs: StageRefs) {
  const store = useEditorStoreApi();
  const layer = useEditorStore(croppable);
  /** What the overlay shows now. */
  const cropRef = useRef<Box | null>(null);
  const isRotated = layer !== null && layer.rotation !== 0;

  useEffect(() => {
    if (isRotated) {
      toast.error("Reset image rotation before cropping");
      store.getState().setActiveTool("select");
    }
  }, [isRotated, store]);

  const apply = async (target: ImageLayer, crop: Box) => {
    try {
      const img = await cachedImage(refs.imageCache, target.dataUrl);
      const updates = croppedLayer(target, img, crop);
      const state = store.getState();
      // Another tool or image was picked while the picture was read
      if (croppable(state)?.id !== target.id) {
        return;
      }
      if (updates) {
        state.pushHistory("Crop");
        state.updateLayer(target.id, updates);
      }
      state.setActiveTool("select");
    } catch {
      toast.error("Failed to crop the image");
    }
  };

  useCanvasKeys((e) => {
    if (!layer) {
      return;
    }
    if (e.key === "Enter" && cropRef.current) {
      e.preventDefault();
      apply(layer, cropRef.current);
    } else if (e.key === "Escape") {
      e.preventDefault();
      store.getState().setActiveTool("select");
    }
  });

  return { cropRef, layer: isRotated ? null : layer };
}
