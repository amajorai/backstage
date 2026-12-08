/**
 * The Backstage logo for the watermark badge: a curtain drawn aside around a
 * solid dot, together the b of Backstage.
 *
 * The two cuts are the ones in components/backstage-mark.tsx (a test keeps
 * them equal). Their paths hold only lines and circular arcs, so they are
 * drawn with moveTo, lineTo and ellipse, which every 2D context has. That
 * keeps Path2D out of the exporters, which also run where it does not exist.
 */

export interface MarkCut {
  /** SVG path data in the logo's 512 space. */
  d: string;
  /** The box the ink fills in that space. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export const MARK_FULL: MarkCut = {
  d: "M101 146A62 62 0 0 1 163 84A62 62 0 0 1 225 146V189.52A24 24 0 0 1 215.7 208.5A136 136 0 0 0 189.28 396.36A18 18 0 0 1 174.76 425H151A50 50 0 0 1 101 375ZM187 316a112 112 0 1 0 224 0a112 112 0 1 0 -224 0Z",
  x: 101,
  y: 84,
  width: 310,
  height: 344,
};

/** The cut with a wider gap, so the two pieces stay apart when small. */
export const MARK_SMALL: MarkCut = {
  d: "M92 145A65 65 0 0 1 157 80A65 65 0 0 1 222 145V186.06A20 20 0 0 1 214.38 201.77A148 148 0 0 0 186.12 404.79A14 14 0 0 1 174.78 427H142A50 50 0 0 1 92 377ZM194 318a112 112 0 1 0 224 0a112 112 0 1 0 -224 0Z",
  x: 92,
  y: 80,
  width: 326,
  height: 350,
};

/** Tallest logo, in pixels, that still gets the small cut. */
const SMALL_CUT_MAX_PX = 32;

export const markCutFor = (heightPx: number): MarkCut =>
  heightPx <= SMALL_CUT_MAX_PX ? MARK_SMALL : MARK_FULL;

interface Point {
  x: number;
  y: number;
}

export type MarkSegment =
  | { kind: "move" | "line"; x: number; y: number }
  | {
      kind: "arc";
      cx: number;
      cy: number;
      r: number;
      start: number;
      end: number;
      counterclockwise: boolean;
    }
  | { kind: "close" };

const TOKEN = /[a-zA-Z]|-?\d*\.?\d+/g;
const ARG_COUNT: Record<string, number> = {
  M: 2,
  L: 2,
  H: 1,
  V: 1,
  A: 7,
  Z: 0,
};

/** Where a command ends, from its numbers and the pen before it. */
const endPoint = (
  command: string,
  relative: boolean,
  n: number[],
  pen: Point
): Point => {
  const dx = relative ? pen.x : 0;
  const dy = relative ? pen.y : 0;
  if (command === "H") {
    return { x: n[0] + dx, y: pen.y };
  }
  if (command === "V") {
    return { x: pen.x, y: n[0] + dy };
  }
  if (command === "A") {
    return { x: n[5] + dx, y: n[6] + dy };
  }
  return { x: n[0] + dx, y: n[1] + dy };
};

/** A circular SVG arc from `from` to `to`, as a centre and two angles. */
const arcSegment = (
  from: Point,
  to: Point,
  radius: number,
  large: boolean,
  sweep: boolean
): MarkSegment => {
  const hx = (from.x - to.x) / 2;
  const hy = (from.y - to.y) / 2;
  const half2 = hx * hx + hy * hy;
  const r = Math.max(radius, Math.sqrt(half2));
  const k =
    (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, r * r - half2) / half2);
  const cx = (from.x + to.x) / 2 + k * hy;
  const cy = (from.y + to.y) / 2 - k * hx;
  return {
    kind: "arc",
    cx,
    cy,
    r,
    start: Math.atan2(from.y - cy, from.x - cx),
    end: Math.atan2(to.y - cy, to.x - cx),
    counterclockwise: !sweep,
  };
};

/** Path data made of M, L, H, V, A and Z (either case) as drawable segments. */
export const markSegments = (d: string): MarkSegment[] => {
  const tokens = d.match(TOKEN) ?? [];
  const segments: MarkSegment[] = [];
  let pen: Point = { x: 0, y: 0 };
  let start: Point = pen;
  let i = 0;
  while (i < tokens.length) {
    const letter = tokens[i];
    const command = letter.toUpperCase();
    const count = ARG_COUNT[command];
    if (count === undefined) {
      throw new Error(`Backstage mark: unsupported path command ${letter}`);
    }
    const n = tokens.slice(i + 1, i + 1 + count).map(Number);
    i += 1 + count;
    if (command === "Z") {
      segments.push({ kind: "close" });
      pen = start;
      continue;
    }
    const to = endPoint(command, letter !== command, n, pen);
    if (command === "A") {
      segments.push(arcSegment(pen, to, n[0], n[3] === 1, n[4] === 1));
    } else {
      segments.push({ kind: command === "M" ? "move" : "line", ...to });
    }
    if (command === "M") {
      start = to;
    }
    pen = to;
  }
  return segments;
};

const cache = new Map<string, MarkSegment[]>();

const segmentsOf = (cut: MarkCut): MarkSegment[] => {
  let segments = cache.get(cut.d);
  if (!segments) {
    segments = markSegments(cut.d);
    cache.set(cut.d, segments);
  }
  return segments;
};

type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * Starts a new path on the context with the logo in it, `height` tall with
 * its top-left ink corner at (`left`, `top`). The caller fills it.
 */
export const traceMark = (
  ctx: Context2D,
  cut: MarkCut,
  left: number,
  top: number,
  height: number
): void => {
  const scale = height / cut.height;
  const px = (x: number): number => left + (x - cut.x) * scale;
  const py = (y: number): number => top + (y - cut.y) * scale;
  ctx.beginPath();
  for (const s of segmentsOf(cut)) {
    if (s.kind === "close") {
      ctx.closePath();
    } else if (s.kind === "arc") {
      const r = s.r * scale;
      ctx.ellipse(
        px(s.cx),
        py(s.cy),
        r,
        r,
        0,
        s.start,
        s.end,
        s.counterclockwise
      );
    } else if (s.kind === "move") {
      ctx.moveTo(px(s.x), py(s.y));
    } else {
      ctx.lineTo(px(s.x), py(s.y));
    }
  }
};

/** The SVG transform that puts the cut at the same place as traceMark. */
export const markSvgTransform = (
  cut: MarkCut,
  left: number,
  top: number,
  height: number
): string => {
  const scale = height / cut.height;
  const round = (n: number, digits: number): number =>
    Number(n.toFixed(digits));
  return `translate(${round(left - cut.x * scale, 3)} ${round(top - cut.y * scale, 3)}) scale(${round(scale, 6)})`;
};
