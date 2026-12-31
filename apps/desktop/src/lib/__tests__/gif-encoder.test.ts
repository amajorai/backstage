// biome-ignore-all lint/suspicious/noBitwiseOperators: reads the packed bits of the GIF format
import { describe, expect, test } from "bun:test";
import { createGifEncoder, exportCanvasFramesToGif } from "@/lib/gif-encoder";

type Rgb = [number, number, number];

/** A canvas stand-in whose 2D context returns the given RGBA pixels. */
function fakeCanvas(
  width: number,
  height: number,
  pixel: (x: number, y: number) => Rgb
): HTMLCanvasElement {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y);
      const o = (y * width + x) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }
  const ctx = {
    getImageData: (_x: number, _y: number, w: number, h: number) => {
      if (w !== width || h !== height) {
        throw new Error(`unexpected getImageData size ${w}x${h}`);
      }
      return { data, width, height };
    },
  };
  return { getContext: () => ctx } as unknown as HTMLCanvasElement;
}

interface DecodedFrame {
  delayCs: number;
  width: number;
  height: number;
  pixels: Rgb[];
}

interface DecodedGif {
  signature: string;
  width: number;
  height: number;
  frames: DecodedFrame[];
}

const readU16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);

function readPalette(b: Uint8Array, o: number, packed: number): Rgb[] {
  const size = 2 ** ((packed & 0x07) + 1);
  const out: Rgb[] = [];
  for (let i = 0; i < size; i++) {
    out.push([b[o + i * 3], b[o + i * 3 + 1], b[o + i * 3 + 2]]);
  }
  return out;
}

/** Plain GIF LZW decoder (spec section 22), enough to read our own output. */
function lzwDecode(data: Uint8Array, minCodeSize: number, count: number) {
  const clear = 1 << minCodeSize;
  const end = clear + 1;
  let codeSize = minCodeSize + 1;
  let dict: number[][] = [];
  const reset = () => {
    dict = [];
    for (let i = 0; i < clear; i++) {
      dict.push([i]);
    }
    dict.push([], []);
    codeSize = minCodeSize + 1;
  };
  reset();
  const out: number[] = [];
  let prev: number[] | null = null;
  let bitPos = 0;
  while (out.length < count) {
    let code = 0;
    for (let i = 0; i < codeSize; i++) {
      const byte = data[(bitPos + i) >> 3];
      code |= ((byte >> ((bitPos + i) & 7)) & 1) << i;
    }
    bitPos += codeSize;
    if (code === clear) {
      reset();
      prev = null;
      continue;
    }
    if (code === end) {
      break;
    }
    let entry: number[];
    if (code < dict.length) {
      entry = dict[code];
    } else if (prev) {
      entry = [...prev, prev[0]];
    } else {
      throw new Error("bad LZW stream");
    }
    out.push(...entry);
    if (prev) {
      dict.push([...prev, entry[0]]);
      if (dict.length === 1 << codeSize && codeSize < 12) {
        codeSize++;
      }
    }
    prev = entry;
  }
  return out;
}

function decodeGif(bytes: Uint8Array): DecodedGif {
  const signature = String.fromCharCode(...bytes.slice(0, 6));
  const width = readU16(bytes, 6);
  const height = readU16(bytes, 8);
  const lsdPacked = bytes[10];
  let o = 13;
  let globalPalette: Rgb[] = [];
  if (lsdPacked & 0x80) {
    globalPalette = readPalette(bytes, o, lsdPacked);
    o += globalPalette.length * 3;
  }
  const frames: DecodedFrame[] = [];
  let delayCs = 0;
  while (o < bytes.length) {
    const block = bytes[o];
    if (block === 0x3b) {
      break;
    }
    if (block === 0x21) {
      const label = bytes[o + 1];
      if (label === 0xf9) {
        delayCs = readU16(bytes, o + 4);
      }
      o += 2;
      while (bytes[o] !== 0) {
        o += bytes[o] + 1;
      }
      o += 1;
      continue;
    }
    if (block !== 0x2c) {
      throw new Error(`unexpected block 0x${block.toString(16)} at ${o}`);
    }
    const fw = readU16(bytes, o + 5);
    const fh = readU16(bytes, o + 7);
    const packed = bytes[o + 9];
    o += 10;
    let palette = globalPalette;
    if (packed & 0x80) {
      palette = readPalette(bytes, o, packed);
      o += palette.length * 3;
    }
    const minCodeSize = bytes[o];
    o += 1;
    const chunks: number[] = [];
    while (bytes[o] !== 0) {
      const len = bytes[o];
      chunks.push(...bytes.slice(o + 1, o + 1 + len));
      o += len + 1;
    }
    o += 1;
    const indices = lzwDecode(Uint8Array.from(chunks), minCodeSize, fw * fh);
    frames.push({
      delayCs,
      width: fw,
      height: fh,
      pixels: indices.map((i) => palette[i]),
    });
  }
  return { signature, width, height, frames };
}

const RED: Rgb = [255, 0, 0];
const BLUE: Rgb = [0, 0, 255];
const OFF_GREY: Rgb = [10, 20, 30];

describe("createGifEncoder", () => {
  test("encodes every pixel with its own colour (RGBA input, not packed RGB)", () => {
    // 3x3: width * height * 3 = 27 bytes, not a multiple of 4. The old RGB
    // packing threw a RangeError here when gifenc viewed it as Uint32Array.
    const w = 3;
    const h = 3;
    const pattern = (x: number, y: number): Rgb =>
      (x + y) % 2 === 0 ? RED : BLUE;
    const encoder = createGifEncoder({ width: w, height: h });
    encoder.addFrame(fakeCanvas(w, h, pattern), 100);
    const gif = decodeGif(encoder.getBytes());

    expect(gif.signature).toBe("GIF89a");
    expect(gif.width).toBe(w);
    expect(gif.height).toBe(h);
    expect(gif.frames).toHaveLength(1);
    const expected: Rgb[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        expected.push(pattern(x, y));
      }
    }
    expect(gif.frames[0].pixels).toEqual(expected);
  });

  test("keeps a colour whose channels differ (no channel shift between pixels)", () => {
    // 4x2 = 24 RGB bytes, so the old code did not throw; it read
    // (10,20,30,10),(20,30,10,20)... and produced shifted colours.
    const w = 4;
    const h = 2;
    const encoder = createGifEncoder({ width: w, height: h });
    encoder.addFrame(
      fakeCanvas(w, h, () => OFF_GREY),
      50
    );
    const gif = decodeGif(encoder.getBytes());
    expect(gif.frames[0].pixels).toEqual(
      Array.from({ length: w * h }, () => OFF_GREY)
    );
  });

  test("writes frame delays in centiseconds from milliseconds, once", () => {
    const encoder = createGifEncoder({ width: 2, height: 2 });
    encoder.addFrame(
      fakeCanvas(2, 2, () => RED),
      100
    );
    encoder.addFrame(
      fakeCanvas(2, 2, () => BLUE),
      250
    );
    const gif = decodeGif(encoder.getBytes());
    expect(gif.frames.map((f) => f.delayCs)).toEqual([10, 25]);
    expect(gif.frames[1].pixels).toEqual([BLUE, BLUE, BLUE, BLUE]);
  });
});

describe("exportCanvasFramesToGif", () => {
  const lengthOf = async (fps: number) => {
    const frames = Array.from({ length: fps * 2 }, () => ({
      canvas: fakeCanvas(1, 1, () => RED),
      delay: 1000 / fps,
    }));
    const size = { width: 1, height: 1 };
    const gif = decodeGif(await exportCanvasFramesToGif(frames, size));
    return {
      frames: gif.frames.length,
      cs: gif.frames.reduce((sum, frame) => sum + frame.delayCs, 0),
    };
  };

  test("two seconds of frames play for two seconds at every frame rate", async () => {
    for (const fps of [5, 10, 15, 20, 25, 30]) {
      expect(await lengthOf(fps)).toEqual({ frames: fps * 2, cs: 200 });
    }
  });

  test("a frame is encoded before the next one is asked for", async () => {
    const steps: string[] = [];
    async function* frames() {
      for (const [i, colour] of [RED, BLUE, OFF_GREY].entries()) {
        await Promise.resolve();
        steps.push(`draw ${i}`);
        const canvas = fakeCanvas(1, 1, () => colour);
        const getContext = canvas.getContext.bind(canvas);
        Object.assign(canvas, {
          getContext: () => {
            steps.push(`encode ${i}`);
            return getContext("2d");
          },
        });
        yield { canvas, delay: 100 };
      }
    }
    const size = { width: 1, height: 1 };
    const gif = decodeGif(await exportCanvasFramesToGif(frames(), size));
    expect(gif.frames.map((frame) => frame.pixels)).toEqual([
      [RED],
      [BLUE],
      [OFF_GREY],
    ]);
    expect(steps).toEqual([
      "draw 0",
      "encode 0",
      "draw 1",
      "encode 1",
      "draw 2",
      "encode 2",
    ]);
  });
});
