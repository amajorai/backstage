import { useEffect, useRef } from "react";
import { type Point, placeNearCursor } from "@/capture/overlay/geometry";

/** Pixels of the frame shown across the loupe (odd, so one sits in the middle). */
const SOURCE_PIXELS = 15;
const ZOOM = 8;
const SIDE = SOURCE_PIXELS * ZOOM;
const LABEL_HEIGHT = 22;

interface LoupeProps {
  frame: HTMLImageElement | null;
  /** Cursor in CSS px of the overlay. */
  cursor: Point;
  scale: number;
  viewport: { width: number; height: number };
}

/**
 * An 8x view of the frozen frame around the cursor, with the pixel under it
 * outlined and its position in physical pixels, for exact edges.
 */
export const Loupe = ({ frame, cursor, scale, viewport }: LoupeProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const px = Math.floor(cursor.x * scale);
  const py = Math.floor(cursor.y * scale);

  useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (!(context && frame?.complete)) {
      return;
    }
    const half = Math.floor(SOURCE_PIXELS / 2);
    context.imageSmoothingEnabled = false;
    context.fillStyle = "#000";
    context.fillRect(0, 0, SIDE, SIDE);
    context.drawImage(
      frame,
      px - half,
      py - half,
      SOURCE_PIXELS,
      SOURCE_PIXELS,
      0,
      0,
      SIDE,
      SIDE
    );
    // The pixel under the cursor.
    context.lineWidth = 2;
    context.strokeStyle = "rgb(0 0 0 / 0.6)";
    context.strokeRect(half * ZOOM - 1, half * ZOOM - 1, ZOOM + 2, ZOOM + 2);
    context.strokeStyle = "#fff";
    context.strokeRect(half * ZOOM, half * ZOOM, ZOOM, ZOOM);
  }, [frame, px, py]);

  const position = placeNearCursor(
    cursor,
    { width: SIDE, height: SIDE + LABEL_HEIGHT },
    viewport
  );

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute overflow-hidden rounded-xl bg-black shadow-[0_8px_24px_rgb(0_0_0/0.5)] ring-1 ring-white/25"
      style={{ left: position.x, top: position.y, width: SIDE }}
    >
      <canvas className="block" height={SIDE} ref={canvasRef} width={SIDE} />
      <div className="flex h-[22px] items-center justify-center bg-black/90 text-[11px] text-white/85 tabular-nums">
        {px}, {py}
      </div>
    </div>
  );
};
