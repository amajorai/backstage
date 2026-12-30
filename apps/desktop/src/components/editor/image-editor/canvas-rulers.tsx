// The rulers of the image editor; pressing on one starts a new guide.
import { type RefObject, useLayoutEffect, useRef } from "react";
import type { CanvasView } from "@/components/editor/image-editor/use-canvas-view";
import { drawRuler, RULER_SIZE } from "@/lib/draw-ruler";
import type { Size } from "@/lib/export-options";

interface CanvasRulersProps {
  canvasSize: Size;
  isDark: boolean;
  startPendingGuideRef: RefObject<((type: "h" | "v") => void) | null>;
  view: CanvasView;
}

export function CanvasRulers({
  canvasSize,
  isDark,
  startPendingGuideRef,
  view: { panOffset, scale, workspaceSize },
}: CanvasRulersProps) {
  const topRef = useRef<HTMLCanvasElement>(null);
  const leftRef = useRef<HTMLCanvasElement>(null);
  const width = Math.max(1, workspaceSize.width - RULER_SIZE);
  const height = Math.max(1, workspaceSize.height - RULER_SIZE);
  // Where the image starts, seen from the end of the other ruler
  const left =
    (workspaceSize.width - canvasSize.width * scale) / 2 -
    RULER_SIZE +
    panOffset.x;
  const top =
    (workspaceSize.height - canvasSize.height * scale) / 2 -
    RULER_SIZE +
    panOffset.y;

  useLayoutEffect(() => {
    if (topRef.current) {
      drawRuler(topRef.current, {
        axis: "x",
        isDark,
        length: width,
        origin: left,
        scale,
      });
    }
    if (leftRef.current) {
      drawRuler(leftRef.current, {
        axis: "y",
        isDark,
        length: height,
        origin: top,
        scale,
      });
    }
  }, [height, isDark, left, scale, top, width]);

  return (
    <>
      <div
        className="absolute top-0 left-0 z-[11]"
        style={{
          width: RULER_SIZE,
          height: RULER_SIZE,
          background: isDark ? "#1a1a1a" : "#e5e5e5",
        }}
      />
      <canvas
        className="absolute top-0 z-10 cursor-s-resize"
        height={RULER_SIZE}
        onMouseDown={() => startPendingGuideRef.current?.("h")}
        ref={topRef}
        style={{ left: RULER_SIZE }}
        width={width}
      />
      <canvas
        className="absolute left-0 z-10 cursor-e-resize"
        height={height}
        onMouseDown={() => startPendingGuideRef.current?.("v")}
        ref={leftRef}
        style={{ top: RULER_SIZE }}
        width={RULER_SIZE}
      />
    </>
  );
}
