// Draws the ruler at the top (x) or the left (y) of the image editor.

/** How thick a ruler is, in pixels. */
export const RULER_SIZE = 24;
/** Labels keep at least this distance, so they never touch at a low zoom. */
const MIN_LABEL_GAP = 50;

interface Ruler {
  axis: "x" | "y";
  isDark: boolean;
  /** Pixels on the screen from one end to the other. */
  length: number;
  /** Where the image's 0 is on the ruler. */
  origin: number;
  /** Screen pixels for each pixel of the image. */
  scale: number;
}

function tickLength(value: number, majorInterval: number): number {
  if (value % majorInterval === 0) {
    return 10;
  }
  return value % (majorInterval / 2) === 0 ? 7 : 4;
}

function drawLabel(
  ctx: CanvasRenderingContext2D,
  axis: Ruler["axis"],
  label: string,
  at: number,
  tick: number
): void {
  if (axis === "x") {
    ctx.fillText(label, at, RULER_SIZE - tick - 2);
    return;
  }
  ctx.save();
  ctx.translate(RULER_SIZE - tick - 2, at);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(label, 0, 0);
  ctx.restore();
}

export function drawRuler(
  canvas: HTMLCanvasElement,
  { axis, isDark, length, origin, scale }: Ruler
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }
  const rawInterval = MIN_LABEL_GAP / scale;
  const magnitude = 10 ** Math.floor(Math.log10(rawInterval));
  const majorInterval = Math.ceil(rawInterval / magnitude) * magnitude;
  const step = Math.max(1, Math.floor(majorInterval / 20));

  ctx.fillStyle = isDark ? "#1a1a1a" : "#e5e5e5";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = isDark ? "#555" : "#a3a3a3";
  ctx.fillStyle = isDark ? "#777" : "#737373";
  ctx.font = "8px sans-serif";
  ctx.textAlign = "center";

  const start = Math.ceil(-origin / scale / step) * step;
  const end = Math.floor((length - origin) / scale);
  for (let value = start; value <= end; value += step) {
    const at = origin + value * scale;
    const tick = tickLength(value, majorInterval);
    ctx.beginPath();
    if (axis === "x") {
      ctx.moveTo(at + 0.5, RULER_SIZE);
      ctx.lineTo(at + 0.5, RULER_SIZE - tick);
    } else {
      ctx.moveTo(RULER_SIZE, at + 0.5);
      ctx.lineTo(RULER_SIZE - tick, at + 0.5);
    }
    ctx.stroke();
    if (value % majorInterval === 0) {
      drawLabel(ctx, axis, String(Math.round(value)), at, tick);
    }
  }
}
