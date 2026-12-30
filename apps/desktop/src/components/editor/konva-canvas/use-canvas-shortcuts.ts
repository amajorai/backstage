import { toast } from "@yusufceng1z/ding-react";
import { useCanvasKeys } from "@/components/editor/konva-canvas/use-canvas-keys";
import { useEditorStoreApi } from "@/stores/editor-store-context";
import type { EditorState } from "@/stores/use-editor-store";

const between = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

function resizeBrush(state: EditorState, step: number) {
  const size = between(state.brushSize + step, 1, 200);
  state.setBrushSize(size);
  toast.info(`Brush size: ${size}px`, { duration: 1000, id: "brush-size" });
}

function fadeBrush(state: EditorState, step: number) {
  const opacity = between(
    Math.round((state.brushOpacity + step) * 100) / 100,
    0.01,
    1
  );
  state.setBrushOpacity(opacity);
  toast.info(`Opacity: ${Math.round(opacity * 100)}%`, {
    duration: 1000,
    id: "brush-opacity",
  });
}

type Action = (state: EditorState) => void;

const BRUSH_KEYS = new Map<string, Action>([
  ["[", (state) => resizeBrush(state, -5)],
  ["]", (state) => resizeBrush(state, 5)],
  ["{", (state) => fadeBrush(state, -0.1)],
  ["}", (state) => fadeBrush(state, 0.1)],
]);

const VIEW_KEYS = new Map<string, Action>([
  ["g", (state) => state.toggleGrid()],
  ["r", (state) => state.toggleRulers()],
]);

function actionFor(e: KeyboardEvent, tool: string): Action | undefined {
  if (e.ctrlKey || e.metaKey) {
    return;
  }
  const isPainting = tool === "brush" || tool === "eraser";
  return (
    (e.shiftKey ? VIEW_KEYS.get(e.key.toLowerCase()) : undefined) ??
    (isPainting ? BRUSH_KEYS.get(e.key) : undefined)
  );
}

export function useCanvasShortcuts(onPaste: () => void): void {
  const store = useEditorStoreApi();
  useCanvasKeys((e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
      e.preventDefault();
      onPaste();
      return;
    }
    const state = store.getState();
    const action = actionFor(e, state.activeTool);
    if (action) {
      e.preventDefault();
      action(state);
    }
  });
}
