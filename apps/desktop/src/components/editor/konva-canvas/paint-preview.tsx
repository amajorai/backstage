import type Konva from "konva";
import type { RefObject } from "react";
import { Image as KonvaImage } from "react-konva";
import type { PaintSurface } from "@/lib/paint-stroke";

/** The picture while it is painted on, where its layer is on the canvas. */
export function PaintPreview({
  nodeRef,
  surface,
}: {
  nodeRef: RefObject<Konva.Image | null>;
  surface: PaintSurface;
}) {
  const { flipH, flipV, height, scaleX, scaleY, width } = surface;
  return (
    <KonvaImage
      height={height}
      image={surface.canvas}
      listening={false}
      offsetX={flipH ? width : 0}
      offsetY={flipV ? height : 0}
      ref={nodeRef}
      rotation={surface.rotation}
      scaleX={flipH ? -scaleX : scaleX}
      scaleY={flipV ? -scaleY : scaleY}
      width={width}
      x={surface.x}
      y={surface.y}
    />
  );
}
