export interface SelectionSegments {
  hSegs: Array<{ y: number; x1: number; x2: number }>;
  vSegs: Array<{ x: number; y1: number; y2: number }>;
}

export function floodFill(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  tolerance: number
): Uint8Array {
  const mask = new Uint8Array(width * height);
  const sx = Math.round(Math.max(0, Math.min(width - 1, startX)));
  const sy = Math.round(Math.max(0, Math.min(height - 1, startY)));
  const si = (sy * width + sx) * 4;

  const tr = data[si];
  const tg = data[si + 1];
  const tb = data[si + 2];
  const ta = data[si + 3];
  const tol = tolerance * tolerance * 4;

  const matches = (i: number) => {
    const dr = data[i] - tr;
    const dg = data[i + 1] - tg;
    const db = data[i + 2] - tb;
    const da = data[i + 3] - ta;
    return dr * dr + dg * dg + db * db + da * da <= tol;
  };

  const startIdx = sy * width + sx;
  mask[startIdx] = 1;

  // Use typed array stack for perf on large images
  const stack = new Int32Array(width * height);
  let top = 0;
  stack[top++] = startIdx;

  const visit = (n: number) => {
    if (!mask[n] && matches(n * 4)) {
      mask[n] = 1;
      stack[top++] = n;
    }
  };

  while (top > 0) {
    const idx = stack[--top];
    const x = idx % width;
    if (idx >= width) {
      visit(idx - width);
    }
    if (idx < width * (height - 1)) {
      visit(idx + width);
    }
    if (x > 0) {
      visit(idx - 1);
    }
    if (x < width - 1) {
      visit(idx + 1);
    }
  }

  return mask;
}

/** The stretches [from, to] of a line, `length` steps long, that are an edge. */
function edgeRuns(
  length: number,
  isEdge: (step: number) => boolean
): [number, number][] {
  const runs: [number, number][] = [];
  let start = -1;
  for (let step = 0; step <= length; step++) {
    const edge = step < length && isEdge(step);
    if (edge && start < 0) {
      start = step;
    } else if (!edge && start >= 0) {
      runs.push([start, step]);
      start = -1;
    }
  }
  return runs;
}

export function buildSelectionSegments(
  mask: Uint8Array,
  width: number,
  height: number
): SelectionSegments {
  const hSegs: SelectionSegments["hSegs"] = [];
  const vSegs: SelectionSegments["vSegs"] = [];

  for (let y = 0; y <= height; y++) {
    const runs = edgeRuns(width, (x) => {
      const above = y > 0 ? mask[(y - 1) * width + x] : 0;
      const below = y < height ? mask[y * width + x] : 0;
      return above !== below;
    });
    for (const [x1, x2] of runs) {
      hSegs.push({ y, x1, x2 });
    }
  }

  for (let x = 0; x <= width; x++) {
    const runs = edgeRuns(height, (y) => {
      const left = x > 0 ? mask[y * width + (x - 1)] : 0;
      const right = x < width ? mask[y * width + x] : 0;
      return left !== right;
    });
    for (const [y1, y2] of runs) {
      vSegs.push({ x, y1, y2 });
    }
  }

  return { hSegs, vSegs };
}

export function drawMarchingAnts(
  ctx: CanvasRenderingContext2D,
  segments: SelectionSegments,
  dashOffset: number,
  // transform: image pixel → screen pixel
  toScreenX: (x: number) => number,
  toScreenY: (y: number) => number,
  // screen pixels per image pixel — scales dash size with zoom
  pixelSize = 1
): void {
  const DASH = Math.max(2, 5 * pixelSize);

  ctx.save();
  ctx.lineWidth = Math.max(1, pixelSize);

  for (let pass = 0; pass < 2; pass++) {
    ctx.setLineDash([DASH, DASH]);
    ctx.lineDashOffset = pass === 0 ? -dashOffset : -(dashOffset + DASH);
    ctx.strokeStyle = pass === 0 ? "#fff" : "#000";

    ctx.beginPath();
    for (const { y, x1, x2 } of segments.hSegs) {
      ctx.moveTo(toScreenX(x1), toScreenY(y));
      ctx.lineTo(toScreenX(x2), toScreenY(y));
    }
    for (const { x, y1, y2 } of segments.vSegs) {
      ctx.moveTo(toScreenX(x), toScreenY(y1));
      ctx.lineTo(toScreenX(x), toScreenY(y2));
    }
    ctx.stroke();
  }

  ctx.restore();
}

export function fillPolygon(
  points: Array<{ x: number; y: number }>,
  width: number,
  height: number
): Uint8Array {
  const mask = new Uint8Array(width * height);
  if (points.length < 3) {
    return mask;
  }
  const n = points.length;
  for (let y = 0; y < height; y++) {
    const xs: number[] = [];
    for (let i = 0; i < n; i++) {
      const p1 = points[i];
      const p2 = points[(i + 1) % n];
      if ((p1.y <= y && p2.y > y) || (p2.y <= y && p1.y > y)) {
        xs.push(p1.x + ((y - p1.y) / (p2.y - p1.y)) * (p2.x - p1.x));
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const x1 = Math.max(0, Math.ceil(xs[i]));
      const x2 = Math.min(width - 1, Math.floor(xs[i + 1]));
      for (let x = x1; x <= x2; x++) {
        mask[y * width + x] = 1;
      }
    }
  }
  return mask;
}

export function addToMask(base: Uint8Array, addition: Uint8Array): Uint8Array {
  const result = new Uint8Array(base.length);
  for (let i = 0; i < base.length; i++) {
    result[i] = base[i] || addition[i] ? 1 : 0;
  }
  return result;
}

export function subtractFromMask(
  base: Uint8Array,
  subtraction: Uint8Array
): Uint8Array {
  const result = new Uint8Array(base.length);
  for (let i = 0; i < base.length; i++) {
    result[i] = base[i] && !subtraction[i] ? 1 : 0;
  }
  return result;
}
