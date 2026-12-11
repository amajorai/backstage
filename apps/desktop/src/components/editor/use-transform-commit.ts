import type Konva from "konva";
import { type RefObject, useCallback, useRef } from "react";
import { commitTransform } from "@/lib/transform-commit";
import type { EditorStore, Page } from "@/stores/use-editor-store";

/**
 * The undo step of a resize or rotate with the selection handles. `start`
 * goes on the Transformer's transformstart and keeps the pages and the
 * transformed layers from the press; `end` goes on its transformend and adds
 * a "Transform" step only when a transformed layer really changed (see
 * commitTransform), so a click on a handle leaves the project saved.
 */
export function useTransformCommit(
  editorStore: EditorStore,
  transformerRef: RefObject<Konva.Transformer | null>
) {
  const startRef = useRef<{ pages: Page[]; ids: string[] } | null>(null);

  const start = useCallback(() => {
    startRef.current = {
      pages: editorStore.getState().pages,
      ids: transformerRef.current?.nodes().map((node) => node.id()) ?? [],
    };
  }, [editorStore, transformerRef]);

  const end = useCallback(() => {
    const pressed = startRef.current;
    startRef.current = null;
    if (!pressed) {
      return;
    }
    // Konva fires the Transformer's transformend before the layers' own,
    // which write the rest of the change, so compare once they have run.
    queueMicrotask(() => {
      commitTransform(editorStore.getState(), pressed.pages, pressed.ids);
    });
  }, [editorStore]);

  return { start, end };
}
