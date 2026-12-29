// The picture on the first and last page of the Windows Setup: the Backstage
// mark and wordmark over the corner of a keyboard that fades out upwards.
// One drawing in two colour sets, light and dark, to match the Windows theme
// (src-tauri/windows/installer-theme.nsh picks the file).
//   cd apps/desktop/scripts/windows-icons && bun install && bun run installer
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { GLYPH_TIGHT, INK, markD, PAPER } from "./art.mjs";

const out = join(import.meta.dirname, "../../src-tauri/windows");

// The wordmark's outlines come from the brand kit, so there is no font here.
const LOCKUP = join(
  import.meta.dirname,
  "../../../web/public/brand/lockup/backstage-logo-on-light.svg"
);
const WORDMARK_PATH =
  /<path fill="#000000" transform="translate\([^)]*\)" d="([^"]+)"/;
const wordmark = readFileSync(LOCKUP, "utf8").match(WORDMARK_PATH)?.[1];
if (!wordmark) {
  throw new Error(`No wordmark outline in ${LOCKUP}`);
}
// Its capital letters are 100 units high, from the left edge of the B to the
// right edge of the last e.
const WORD = { x0: 6.52, x1: 668.89, cap: 100 };

// The picture is 109 x 193 dialog units on the page, and a dialog unit is not
// the same number of pixels in both of these cases:
//   - you signed in to Windows at this scale: the units come from the font;
//   - you changed the scale after you signed in at 100%: Windows multiplies the
//     units of 100% and rounds to the nearest whole pixel, a half down.
// There is a picture for each, so nothing is stretched. The first one, for
// 100%, is the file tauri.conf.json names.
const SIZES = [
  { file: "", scale: 1, w: 164, h: 314 },
  { file: "-191x386", scale: 1.25, w: 191, h: 386 },
  { file: "-218x386", scale: 1.25, w: 218, h: 386 },
  { file: "-245x458", scale: 1.5, w: 245, h: 458 },
  { file: "-245x483", scale: 1.5, w: 245, h: 483 },
  { file: "-273x555", scale: 1.75, w: 273, h: 555 },
  { file: "-300x579", scale: 1.75, w: 300, h: 579 },
  { file: "-327x603", scale: 2, w: 327, h: 603 },
  { file: "-327x627", scale: 2, w: 327, h: 627 },
];

const SCHEMES = [
  {
    file: "",
    bg: "#f4f4f5",
    deck: "#e4e4e7",
    key: "#ffffff",
    hero: INK,
    glyph: PAPER,
  },
  {
    file: "-dark",
    bg: INK,
    deck: "#18181b",
    key: "#27272a",
    hero: PAPER,
    glyph: INK,
  },
];

// The keyboard at 100%: key side, gap between keys, corner, the deck's edge
// around the keys, and the space left of and below the deck.
const KEY = 22;
const GAP = 4;
const KEY_RADIUS = 5.5;
const DECK_EDGE = 6;
const DECK_RADIUS = 12;
const MARGIN = 14;
// Key widths per row, in keys. The rows run off the right edge.
const ROWS = [
  [1, 1, 1, 1, 1, 1, 1, 1],
  [1.5, 1, 1, 1, 1, 1, 1, 1],
  [1.75, 1, 1, 1, 1, 1, 1, 1],
  [2.25, 1, 1, 1, 1, 1, 1, 1],
  [1, 1, 1, 1.25, 5],
];
const MARK_HEIGHT = 52;
const CAP_HEIGHT = 14;
const BETWEEN = 18;

/** The mark, `height` px high, centred on (cx, cy). */
function mark(cx, cy, height, fill) {
  const { x, y, w, h } = GLYPH_TIGHT;
  const s = height / h;
  const small = height <= 32;
  return `<path fill="${fill}" transform="translate(${cx} ${cy}) scale(${s}) translate(${-(x + w / 2)} ${-(y + h / 2)})" d="${markD(small)}"/>`;
}

function sidebar({ w, h, scale }, colors) {
  // Every edge of a key lands on a whole pixel, so the keys stay sharp.
  const px = (n) => Math.round(n * scale);
  const key = px(KEY);
  const pitch = key + px(GAP);
  const edge = px(DECK_EDGE);
  const left = px(MARGIN);
  const deckHeight = ROWS.length * pitch - px(GAP) + 2 * edge;
  const deckTop = h - px(MARGIN) - deckHeight;
  const body = [
    `<rect width="${w}" height="${h}" fill="${colors.bg}"/>`,
    `<rect x="${left}" y="${deckTop}" width="${w}" height="${deckHeight}" rx="${px(DECK_RADIUS)}" fill="${colors.deck}"/>`,
  ];

  ROWS.forEach((row, r) => {
    const y = deckTop + edge + r * pitch;
    let start = 0;
    for (const units of row) {
      const x = left + edge + Math.round(start * pitch);
      start += units;
      const width = left + edge + Math.round(start * pitch) - px(GAP) - x;
      // The bottom left key wears the mark.
      const hero = r === ROWS.length - 1 && x === left + edge;
      body.push(
        `<rect x="${x}" y="${y}" width="${width}" height="${key}" rx="${KEY_RADIUS * scale}" fill="${hero ? colors.hero : colors.key}"/>`
      );
      if (hero) {
        body.push(mark(x + width / 2, y + key / 2, key * 0.56, colors.glyph));
      }
    }
  });

  // The background laid over the top rows: solid at the deck's top edge, gone
  // a little into the third row.
  const fadeTop = deckTop - px(2);
  const fadeHeight = px(2) + edge + 2.2 * pitch;
  body.push(
    `<defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${colors.bg}"/><stop offset="0.35" stop-color="${colors.bg}" stop-opacity="0.85"/><stop offset="1" stop-color="${colors.bg}" stop-opacity="0"/></linearGradient></defs>`,
    `<rect y="${fadeTop}" width="${w}" height="${fadeHeight}" fill="url(#fade)"/>`
  );

  // The mark and the wordmark, centred in the space above the keyboard.
  const markHeight = px(MARK_HEIGHT);
  const cap = px(CAP_HEIGHT);
  const group = markHeight + px(BETWEEN) + cap;
  const top = Math.round((fadeTop + 0.6 * pitch - group) / 2);
  body.push(mark(w / 2, top + markHeight / 2, markHeight, colors.hero));
  const s = cap / WORD.cap;
  const wordX = w / 2 - ((WORD.x0 + WORD.x1) / 2) * s;
  body.push(
    `<path fill="${colors.hero}" transform="translate(${wordX} ${top + group}) scale(${s})" d="${wordmark}"/>`
  );

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body.join("")}</svg>`;
}

/** A 24-bit .bmp, the kind NSIS and every Windows version can load. */
function bmp(rgb, w, h) {
  const rowBytes = Math.ceil((w * 3) / 4) * 4;
  const data = Buffer.alloc(54 + rowBytes * h);
  data.write("BM", 0, "latin1");
  data.writeUInt32LE(data.length, 2);
  data.writeUInt32LE(54, 10);
  data.writeUInt32LE(40, 14);
  data.writeInt32LE(w, 18);
  data.writeInt32LE(h, 22);
  data.writeUInt16LE(1, 26);
  data.writeUInt16LE(24, 28);
  data.writeUInt32LE(rowBytes * h, 34);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = ((h - 1 - y) * w + x) * 3;
      const to = 54 + y * rowBytes + x * 3;
      data[to] = rgb[from + 2];
      data[to + 1] = rgb[from + 1];
      data[to + 2] = rgb[from];
    }
  }
  return data;
}

for (const colors of SCHEMES) {
  for (const size of SIZES) {
    const rgb = await sharp(Buffer.from(sidebar(size, colors)))
      .removeAlpha()
      .raw()
      .toBuffer();
    writeFileSync(
      join(out, `installer-sidebar${colors.file}${size.file}.bmp`),
      bmp(rgb, size.w, size.h)
    );
  }
}
console.log(`${SCHEMES.length * SIZES.length} pictures written in ${out}`);
