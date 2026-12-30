import { useEffect, useRef } from "react";
import type { StageView } from "@/components/editor/konva-canvas/stage-view";
import type {
  Lasso,
  MagicSelection,
} from "@/components/editor/konva-canvas/use-magic-select";
import { drawMarchingAnts } from "@/lib/magic-select";
import type { Point } from "@/lib/paint-stroke";
import type { ImageLayer } from "@/stores/use-editor-store";

/** Of a dash and its gap, and how far they move in a frame. In layer pixels. */
const DASH_PERIOD = 10;
const DASH_SPEED = 0.4;

/** Draws in the place and rotation of a layer. `pixel`: the screen size of one. */
function drawOnLayer(
  ctx: CanvasRenderingContext2D,
  view: StageView,
  layer: ImageLayer,
  draw: (place: { pixel: number; toX: Scale; toY: Scale }) => void
) {
  const { offsetX, offsetY, scale } = view;
  ctx.save();
  ctx.translate(offsetX + layer.x * scale, offsetY + layer.y * scale);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  draw({
    pixel: Math.sqrt(Math.abs(layer.scaleX * layer.scaleY)) * scale,
    toX: (x) => x * layer.scaleX * scale,
    toY: (y) => y * layer.scaleY * scale,
  });
  ctx.restore();
}

type Scale = (value: number) => number;

function drawPath(
  ctx: CanvasRenderingContext2D,
  points: readonly Point[],
  { dash, offset, width }: { dash: number; offset: number; width: number }
) {
  ctx.lineWidth = width;
  ctx.setLineDash([dash, dash]);
  ctx.beginPath();
  for (const { x, y } of points) {
    ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.strokeStyle = "#fff";
  ctx.lineDashOffset = -offset;
  ctx.stroke();
  ctx.strokeStyle = "#000";
  ctx.lineDashOffset = -(offset + dash);
  ctx.stroke();
}

/** The moving outline of a magic selection and of a lasso being drawn. */
export function MarchingAnts({
  lasso,
  selection,
  view,
}: {
  lasso: Lasso | null;
  selection: MagicSelection | null;
  view: StageView;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) {
      return;
    }
    let moved = 0;
    let frame = 0;
    const draw = () => {
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      if (selection) {
        drawOnLayer(ctx, view, selection.layer, ({ pixel, toX, toY }) =>
          drawMarchingAnts(
            ctx,
            selection.segments,
            moved * pixel,
            toX,
            toY,
            pixel
          )
        );
      }
      if (lasso) {
        drawOnLayer(ctx, view, lasso.layer, ({ pixel, toX, toY }) =>
          drawPath(
            ctx,
            lasso.points.map(({ x, y }) => ({ x: toX(x), y: toY(y) })),
            {
              dash: Math.max(2, 4 * pixel),
              offset: moved * pixel,
              width: Math.max(1, pixel),
            }
          )
        );
      }
      moved = (moved + DASH_SPEED) % DASH_PERIOD;
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [lasso, selection, view]);

  return (
    <canvas
      className="pointer-events-none absolute top-0 left-0 z-[15]"
      height={view.workspaceHeight}
      ref={canvasRef}
      width={view.workspaceWidth}
    />
  );
}
