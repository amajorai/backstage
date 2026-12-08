// The Backstage mark, round 6 (7 Dec 2026): a curtain drawn aside around a
// solid dot. Together they are a lowercase b. Two solid pieces with an even
// gap, one colour, like the A Major, Ryu and Update Night marks.
// 512 x 512 space, centred on (256, 256). Every icon is drawn from this file.
import { readFileSync } from "node:fs";

export const TILE_PATH = readFileSync(new URL("./tile-path.txt", import.meta.url), "utf8").trim();

export const INK = "#000000";
export const PAPER = "#ffffff";

// Full cut, and a small cut (32 px and under) with a wider gap so the two
// pieces stay apart at one pixel.
export const FULL = { x0: 101, x1: 225, y0: 84, y1: 425, cx: 299, cy: 316, rd: 112, gap: 24, rt: 62, rb: 50, f1: 24, f2: 18 };
export const SMALL = { x0: 92, x1: 222, y0: 80, y1: 427, cx: 306, cy: 318, rd: 112, gap: 36, rt: 65, rb: 50, f1: 20, f2: 14 };
export const cutFor = (px) => (px <= 32 ? SMALL : FULL);

const f = (n) => Number(n.toFixed(2));

/** The two pieces as path data: lines and circular arcs only. */
export function pieces(p = FULL) {
  const R = p.rd + p.gap;
  // Round corner where the stem's right edge meets the bite.
  const fx1 = p.x1 - p.f1;
  const fy1 = p.cy - Math.sqrt((R + p.f1) ** 2 - (fx1 - p.cx) ** 2);
  const t1 = [p.cx + (R * (fx1 - p.cx)) / (R + p.f1), p.cy + (R * (fy1 - p.cy)) / (R + p.f1)];
  // Round corner where the bite meets the stem's foot.
  const fy2 = p.y1 - p.f2;
  const fx2 = p.cx - Math.sqrt((R + p.f2) ** 2 - (fy2 - p.cy) ** 2);
  const t2 = [p.cx + (R * (fx2 - p.cx)) / (R + p.f2), p.cy + (R * (fy2 - p.cy)) / (R + p.f2)];
  const stem =
    `M${f(p.x0)} ${f(p.y0 + p.rt)}` +
    `A${p.rt} ${p.rt} 0 0 1 ${f(p.x0 + p.rt)} ${f(p.y0)}` +
    (p.x1 - p.rt > p.x0 + p.rt ? `H${f(p.x1 - p.rt)}` : "") +
    `A${p.rt} ${p.rt} 0 0 1 ${f(p.x1)} ${f(p.y0 + p.rt)}` +
    `V${f(fy1)}` +
    `A${p.f1} ${p.f1} 0 0 1 ${f(t1[0])} ${f(t1[1])}` +
    `A${R} ${R} 0 0 0 ${f(t2[0])} ${f(t2[1])}` +
    `A${p.f2} ${p.f2} 0 0 1 ${f(fx2)} ${f(p.y1)}` +
    `H${f(p.x0 + p.rb)}` +
    `A${p.rb} ${p.rb} 0 0 1 ${f(p.x0)} ${f(p.y1 - p.rb)}Z`;
  const dot = `M${f(p.cx - p.rd)} ${f(p.cy)}a${p.rd} ${p.rd} 0 1 0 ${2 * p.rd} 0a${p.rd} ${p.rd} 0 1 0 ${-2 * p.rd} 0Z`;
  return { stem, dot, d: stem + dot };
}

/** Path data of the whole mark. */
export const markD = (small = false) => pieces(small ? SMALL : FULL).d;

/** The mark's art in the 512 space. px picks the cut. */
export function art({ px = 512, fill = PAPER } = {}) {
  return `<path fill="${fill}" d="${pieces(cutFor(px)).d}"/>`;
}

const scaled = (s, inner) =>
  s === 1 ? inner : `<g transform="translate(256 256) scale(${s}) translate(-256 -256)">${inner}</g>`;

const svg = (w, h, viewBox, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${viewBox}">${body}</svg>`;

// How much of the tile the mark takes: the full cut leaves air around it like
// the Update Night tile, the small cut fills more so it reads at 16 px.
export const tileScale = (px) => (px <= 32 ? 0.98 : 0.86);

/** Black rounded tile with transparent corners. pad is the empty margin, 0 to 0.5. */
export function tile(n, { pad = 0 } = {}) {
  const px = n * (1 - 2 * pad);
  const m = (512 * pad) / (1 - 2 * pad);
  const body = `<path fill="${INK}" d="${TILE_PATH}"/>` + scaled(tileScale(px), art({ px }));
  return svg(n, n, `${-m} ${-m} ${512 + 2 * m} ${512 + 2 * m}`, body);
}

/** Full-bleed square, for systems that cut their own shape (iOS, maskable PWA). */
export function square(n, { scale = 1 } = {}) {
  const s = scale * tileScale(n * scale);
  return svg(n, n, "0 0 512 512", `<rect width="512" height="512" fill="${INK}"/>` + scaled(s, art({ px: n * scale })));
}

/** Circle, for Android's legacy round icon. */
export function round(n, { scale = 0.74 } = {}) {
  return svg(n, n, "0 0 512 512", `<circle cx="256" cy="256" r="244" fill="${INK}"/>` + scaled(scale, art({ px: n * scale })));
}

/** Art only on a transparent layer, sized for Android's adaptive icon safe zone. */
export function foreground(n, { scale = 0.58, fill = PAPER } = {}) {
  return svg(n, n, "0 0 512 512", scaled(scale, art({ px: n * scale, fill })));
}

/** A tile centred on a transparent canvas of any shape (Windows wide tile). */
export function banner(w, h, { fill = 0.78 } = {}) {
  const side = Math.round(h * fill);
  const inner = tile(side).replace("<svg ", `<svg x="${(w - side) / 2}" y="${(h - side) / 2}" `);
  return svg(w, h, `0 0 ${w} ${h}`, inner);
}

/** Vector favicon: the small cut on the tile. */
export function faviconSvg() {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><title>Backstage</title>` +
    `<path fill="${INK}" d="${TILE_PATH}"/>${scaled(tileScale(32), art({ px: 32 }))}</svg>\n`
  );
}

// The mark alone: 310 x 344 in the full cut. A square box with a little air.
export const GLYPH_BOX = "76 76 360 360";
// The tight box, for setting the mark next to type.
export const GLYPH_TIGHT = { x: 101, y: 84, w: 310, h: 344 };

/** Master files. */
export function masterIcon({ small = false, squareTile = false } = {}) {
  const px = small ? 32 : 512;
  const back = squareTile ? `<rect width="512" height="512" fill="${INK}"/>` : `<path fill="${INK}" d="${TILE_PATH}"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><title>Backstage</title>` +
    `${back}${scaled(tileScale(px), art({ px }))}</svg>\n`
  );
}
/** One colour, no tile. fill can be "currentColor". */
export function masterGlyph({ fill = "currentColor", small = false } = {}) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${GLYPH_BOX}"><title>Backstage</title>` +
    `${art({ fill, px: small ? 32 : 512 })}</svg>\n`
  );
}
