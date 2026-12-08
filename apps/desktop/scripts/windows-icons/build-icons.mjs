// Rewrites the desktop app's Windows icon and the PNGs next to it.
//   cd apps/desktop/scripts/windows-icons && bun install && bun build-icons.mjs
// The sizes in frames.mjs are fitted to the pixel grid (16 to 48 px drawn by
// hand, 60 to 128 px the full cut moved onto whole pixels); every other size
// is drawn from the 512 art in art.mjs.
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { tile } from "./art.mjs";
import { FRAME_SIZES, frameRGBA, framePNG } from "./frames.mjs";

const dir = join(import.meta.dirname, "../../src-tauri/icons");

// Every size Windows asks for at 100 to 200 percent scaling (taskbar, Start,
// Alt-Tab, title bar, Explorer), so it never stretches a neighbour size.
const ICO_SIZES = [16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 128, 256];

const rgbaFor = async (n) =>
  FRAME_SIZES.includes(n) ? frameRGBA(n) : sharp(Buffer.from(tile(n))).ensureAlpha().raw().toBuffer();
const pngFor = async (n) =>
  FRAME_SIZES.includes(n) ? framePNG(n) : sharp(Buffer.from(tile(n))).png({ compressionLevel: 9 }).toBuffer();

/** Windows .ico: 32-bit bitmaps below 256 px, PNG at 256 px. */
async function ico(sizes) {
  const images = [];
  for (const n of sizes) {
    if (n >= 256) {
      images.push(await pngFor(n));
      continue;
    }
    const rgba = await rgbaFor(n);
    const maskRow = Math.ceil(n / 32) * 4;
    const buf = Buffer.alloc(40 + n * n * 4 + maskRow * n);
    buf.writeUInt32LE(40, 0);
    buf.writeInt32LE(n, 4);
    buf.writeInt32LE(n * 2, 8);
    buf.writeUInt16LE(1, 12);
    buf.writeUInt16LE(32, 14);
    buf.writeUInt32LE(n * n * 4, 20);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const s = ((n - 1 - y) * n + x) * 4;
        const d = 40 + (y * n + x) * 4;
        buf[d] = rgba[s + 2];
        buf[d + 1] = rgba[s + 1];
        buf[d + 2] = rgba[s];
        buf[d + 3] = rgba[s + 3];
      }
    }
    images.push(buf);
  }
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  sizes.forEach((n, i) => {
    const e = 6 + 16 * i;
    head[e] = n >= 256 ? 0 : n;
    head[e + 1] = n >= 256 ? 0 : n;
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(images[i].length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += images[i].length;
  });
  return Buffer.concat([head, ...images]);
}

writeFileSync(join(dir, "icon.ico"), await ico(ICO_SIZES));
let count = 0;
for (const name of readdirSync(dir)) {
  if (!name.endsWith(".png")) continue;
  const { width } = await sharp(join(dir, name)).metadata();
  writeFileSync(join(dir, name), await pngFor(width));
  count++;
}
console.log(`icon.ico (${ICO_SIZES.join(", ")}) and ${count} PNGs written in ${dir}`);
