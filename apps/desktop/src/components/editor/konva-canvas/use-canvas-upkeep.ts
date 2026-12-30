// What the rest of the editor needs from the canvas while it is open.
import { type MutableRefObject, useEffect } from "react";
import {
  layerNode,
  textNodeOf,
} from "@/components/editor/konva-canvas/stage-nodes";
import {
  type StageRefs,
  type StageView,
  setCursor,
  withoutOverlay,
} from "@/components/editor/konva-canvas/stage-view";
import { registerTextMeasurer } from "@/lib/text-measure";
import type { EditorTool } from "@/stores/editor-store/types";
import { useEditorStore } from "@/stores/editor-store-context";
import type { Layer } from "@/stores/use-editor-store";

/** Gives the picture as a data URL. */
export type ExportRef = MutableRefObject<(() => string) | null>;

const CURSORS: Partial<Record<EditorTool, string>> = {
  brush: "none",
  eraser: "none",
  eyedropper: "crosshair",
  "magic-select": "crosshair",
};

/** Under which names the pictures of a layer are in the image cache. */
function imageKeys(layer: Layer): string[] {
  switch (layer.type) {
    case "draw":
    case "image":
      return [layer.dataUrl];
    case "animated-image":
      return layer.frames;
    case "svg":
      return [`svg:${layer.id}:${JSON.stringify(layer.colorMap)}`];
    default:
      return [];
  }
}

/** Forgets pictures that no page and no undo step uses any more. */
function useImageCacheUpkeep({ imageCache }: StageRefs) {
  const pages = useEditorStore((s) => s.pages);
  const historyPast = useEditorStore((s) => s.historyPast);
  const historyFuture = useEditorStore((s) => s.historyFuture);
  useEffect(() => {
    const steps = [...historyPast, ...historyFuture];
    const used = new Set(
      [...pages, ...steps.flatMap((step) => step.pages)]
        .flatMap((page) => page.layers)
        .flatMap(imageKeys)
    );
    for (const key of imageCache.current.keys()) {
      if (!used.has(key)) {
        imageCache.current.delete(key);
      }
    }
  }, [historyFuture, historyPast, imageCache, pages]);
}

export function useCanvasUpkeep(
  view: StageView,
  refs: StageRefs,
  exportRef: ExportRef | undefined
): void {
  const activeTool = useEditorStore((s) => s.activeTool);
  useImageCacheUpkeep(refs);

  useEffect(() => {
    setCursor(refs, CURSORS[activeTool] ?? "");
  }, [activeTool, refs]);

  useEffect(
    () =>
      registerTextMeasurer(({ id }) => {
        const node = layerNode(refs, id);
        const text = node && textNodeOf(node);
        return text ? { height: text.height(), width: text.width() } : null;
      }),
    [refs]
  );

  useEffect(() => {
    if (!exportRef) {
      return;
    }
    const { height, offsetX, offsetY, scale, width } = view;
    exportRef.current = () =>
      withoutOverlay(refs, (stage) =>
        stage.toDataURL({
          height: height * scale,
          pixelRatio: 1 / scale,
          width: width * scale,
          x: offsetX,
          y: offsetY,
        })
      );
  }, [exportRef, refs, view]);
}
