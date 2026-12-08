// Hand-tuned frames of the Backstage icon (8 Dec 2026).
// At 48 px and under the 512 drawing is not scaled down. Each size gets its
// own geometry on whole pixels: straight stem edges on the pixel grid, a dot
// whose edges land on whole pixels, and a gap between stem and dot that is
// at least one fully clear pixel wide everywhere.
import sharp from "sharp";
import { FULL, INK, PAPER, pieces, TILE_PATH, tileScale } from "./art.mjs";

// Per size, in pixels of that size. x0..x1 stem, y0..y1 stem height,
// (cx, cy) dot centre, d dot diameter, g gap, rt top round, rb foot round.
export const FRAMES = {
  16: { x0: 3, x1: 7, y0: 2, y1: 14, cx: 9.5, cy: 10.5, d: 7, g: 1, rt: 2, rb: 1 },
  20: { x0: 4, x1: 9, y0: 3, y1: 17, cx: 12, cy: 13, d: 8, g: 1, rt: 2.5, rb: 1.5 },
  24: { x0: 4, x1: 10, y0: 3, y1: 20, cx: 14, cy: 15, d: 10, g: 1, rt: 3, rb: 2 },
  30: { x0: 6, x1: 13, y0: 5, y1: 25, cx: 17.5, cy: 18.5, d: 13, g: 2, rt: 3.5, rb: 2.5 },
  32: { x0: 6, x1: 14, y0: 5, y1: 27, cx: 19, cy: 20, d: 14, g: 2, rt: 4, rb: 3 },
  // 36 is the taskbar at 150 percent: the small cut, one step up from 32.
  36: { x0: 7, x1: 16, y0: 6, y1: 30, cx: 21.5, cy: 22.5, d: 15, g: 2, rt: 4.5, rb: 3, smooth: true },
  // 40, 44 and 48 follow the full cut, like the large sizes; 32 and under the small cut.
  40: { x0: 10, x1: 18, y0: 8, y1: 31, cx: 22.5, cy: 23.5, d: 15, g: 2, rt: 4, rb: 3, smooth: true },
  44: { x0: 11, x1: 20, y0: 9, y1: 35, cx: 25.5, cy: 26.5, d: 17, g: 2, rt: 4.5, rb: 3.5, smooth: true },
  48: { x0: 11, x1: 21, y0: 10, y1: 38, cx: 27, cy: 29, d: 18, g: 2.2, rt: 5, rb: 4, smooth: true },
};

// 60 to 128 px keep the full cut from art.mjs, fillets and all, moved by less
// than half a pixel: the straight stem edges and the four extremes of the dot
// sit on whole pixels, so neither has a grey flank. In pixels of that size:
// x0..x1 stem, y0..y1 stem height, (cx, cy) dot centre, d dot diameter.
export const LARGE = {
  60: { x0: 14, x1: 27, y0: 13, y1: 47, cx: 34.5, cy: 35.5, d: 23 },
  64: { x0: 15, x1: 29, y0: 14, y1: 50, cx: 37, cy: 38, d: 24 },
  72: { x0: 17, x1: 32, y0: 15, y1: 56, cx: 41.5, cy: 43.5, d: 27 },
  80: { x0: 19, x1: 36, y0: 17, y1: 63, cx: 46, cy: 48, d: 30 },
  96: { x0: 23, x1: 43, y0: 20, y1: 75, cx: 55, cy: 58, d: 36 },
  128: { x0: 31, x1: 57, y0: 27, y1: 100, cx: 73, cy: 77, d: 48 },
};
export const FRAME_SIZES = [...Object.keys(FRAMES), ...Object.keys(LARGE)].map(Number);

/** One large size as SVG: the tile from the 512 art, the mark in that size's own pixels. */
function largeSvg(n) {
  const s = LARGE[n];
  const u = (tileScale(n) * n) / 512; // one unit of the 512 art, in pixels of this size
  const p = {
    ...s,
    rd: s.d / 2,
    rt: (s.x1 - s.x0) / 2,
    gap: FULL.gap * u,
    rb: FULL.rb * u,
    f1: FULL.f1 * u,
    f2: FULL.f2 * u,
  };
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}" viewBox="0 0 512 512">` +
    `<path fill="${INK}" d="${TILE_PATH}"/>` +
    `<path fill="${PAPER}" transform="scale(${512 / n})" d="${pieces(p).d}"/></svg>`
  );
}

const SS = 16; // samples per pixel side

/** Coverage (0..1) of a shape test over every pixel of an n x n grid. */
function cover(n, inside) {
  const out = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let hit = 0;
      for (let j = 0; j < SS; j++) {
        for (let i = 0; i < SS; i++) {
          if (inside(x + (i + 0.5) / SS, y + (j + 0.5) / SS)) hit++;
        }
      }
      out[y * n + x] = hit / (SS * SS);
    }
  }
  return out;
}

/** Rectangle with a round top (both corners) and a round foot on the left. */
function inStem(p, x, y) {
  if (x < p.x0 || x > p.x1 || y < p.y0 || y > p.y1) return false;
  const corner = (cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  if (y < p.y0 + p.rt) {
    if (x < p.x0 + p.rt) return corner(p.x0 + p.rt, p.y0 + p.rt, p.rt);
    if (x > p.x1 - p.rt) return corner(p.x1 - p.rt, p.y0 + p.rt, p.rt);
  }
  if (y > p.y1 - p.rb && x < p.x0 + p.rb) return corner(p.x0 + p.rb, p.y1 - p.rb, p.rb);
  return true;
}

/** Alpha of the white mark for one size, with the clear gap enforced. */
export function markAlpha(n) {
  const p = FRAMES[n];
  const r = p.d / 2;
  const R = r + p.g;
  // 24 px and under: a near-binary dot and a stem bite made of whole pixels
  // (the dot grown by one pixel), so the gap has no grey at all.
  const tiny = n <= 24;
  const dot = cover(n, (x, y) => (x - p.cx) ** 2 + (y - p.cy) ** 2 <= r * r);
  if (tiny) {
    for (let k = 0; k < n * n; k++) dot[k] = Math.min(1, Math.max(0, (dot[k] - 0.5) * 2.5 + 0.5));
  }
  const stem = cover(n, (x, y) => inStem(p, x, y) && (tiny || (x - p.cx) ** 2 + (y - p.cy) ** 2 > R * R));
  // Any pixel the dot visibly touches keeps its 8 neighbours free of stem,
  // so there is always a whole clear pixel between the two pieces.
  // 36 px and up have room for a round bite: the stem is cut by a circle one
  // gap wider than the dot, so the gap follows the dot instead of stepping.
  const touch = tiny ? 0.02 : 0.12;
  for (let y = 0; p.smooth ? false : y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (dot[y * n + x] < touch) continue;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < n && yy < n) stem[yy * n + xx] = 0;
        }
      }
    }
  }
  const a = new Float32Array(n * n);
  for (let k = 0; k < n * n; k++) a[k] = Math.min(1, dot[k] + stem[k]);
  return a;
}

const hex = (h) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16));

/** RGBA pixels of the tiled icon at one hand-tuned size. */
export async function frameRGBA(n) {
  if (LARGE[n]) return sharp(Buffer.from(largeSvg(n))).ensureAlpha().raw().toBuffer();
  const tileSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}" viewBox="0 0 512 512"><path fill="#fff" d="${TILE_PATH}"/></svg>`;
  const tileA = await sharp(Buffer.from(tileSvg)).ensureAlpha().raw().toBuffer();
  const m = markAlpha(n);
  const ink = hex(INK);
  const paper = hex(PAPER);
  const out = Buffer.alloc(n * n * 4);
  for (let k = 0; k < n * n; k++) {
    const t = m[k];
    for (let c = 0; c < 3; c++) out[k * 4 + c] = Math.round(ink[c] * (1 - t) + paper[c] * t);
    out[k * 4 + 3] = tileA[k * 4 + 3];
  }
  return out;
}

/** PNG of one hand-tuned size. */
export async function framePNG(n) {
  if (LARGE[n]) return sharp(Buffer.from(largeSvg(n))).png({ compressionLevel: 9 }).toBuffer();
  return sharp(await frameRGBA(n), { raw: { width: n, height: n, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
}
