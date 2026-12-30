import { useEffect, useRef } from "react";
import {
  type StageRefs,
  type StageView,
  workspacePoint,
} from "@/components/editor/konva-canvas/stage-view";
import { useEditorStore } from "@/stores/editor-store-context";

/** A ring the size of the brush, in place of the mouse pointer. */
export function BrushCursor({
  refs,
  view,
}: {
  refs: StageRefs;
  view: StageView;
}) {
  const activeTool = useEditorStore((s) => s.activeTool);
  const brushSize = useEditorStore((s) => s.brushSize);
  const ringRef = useRef<HTMLDivElement>(null);
  const isPainting = activeTool === "brush" || activeTool === "eraser";
  const { cssZoom, scale } = view;

  useEffect(() => {
    const container = refs.container.current;
    if (!(container && isPainting)) {
      return;
    }
    const hide = () => {
      ringRef.current?.style.setProperty("display", "none");
    };
    const follow = (e: MouseEvent) => {
      const point = workspacePoint(refs, e, cssZoom);
      const ring = ringRef.current;
      if (point && ring) {
        ring.style.left = `${point.x}px`;
        ring.style.top = `${point.y}px`;
        ring.style.display = "block";
      }
    };
    container.addEventListener("mousemove", follow);
    container.addEventListener("mouseleave", hide);
    return () => {
      container.removeEventListener("mousemove", follow);
      container.removeEventListener("mouseleave", hide);
    };
  }, [cssZoom, isPainting, refs]);

  if (!isPainting) {
    return null;
  }
  return (
    <div
      className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full"
      ref={ringRef}
      style={{
        border: "1.5px solid rgba(255,255,255,0.9)",
        boxShadow: "0 0 0 1px rgba(0,0,0,0.6)",
        display: "none",
        height: brushSize * scale,
        width: brushSize * scale,
      }}
    />
  );
}
