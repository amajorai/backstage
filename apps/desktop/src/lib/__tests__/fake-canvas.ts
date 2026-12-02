/**
 * A fake HTML canvas for export tests (bun has no DOM).
 *
 * FakeContext2D records every drawing call with the state it ran under
 * (transform, alpha, shadow, styles, font), and keeps a real RGBA pixel
 * buffer: drawImage, getImageData and putImageData work on it, so pixel
 * pipelines can be compared exactly. drawImage rasterises with nearest
 * neighbour sampling and supports axis-aligned transforms only (translate,
 * scale, flips), which is all the export tests need.
 *
 * measureText is deterministic: each character is half the font size wide
 * (plus letter spacing), ascent is 0.8 and descent 0.2 of the font size.
 */

export interface RecordedState {
  transform: [number, number, number, number, number, number];
  alpha: number;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  font: string;
  textAlign: string;
  filter: string;
  composite: string;
}

export interface RecordedCall {
  op: string;
  args: unknown[];
  state: RecordedState;
}

interface PixelSource {
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
}

type Matrix = [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

const STYLE_KEYS = [
  "fillStyle",
  "strokeStyle",
  "lineWidth",
  "globalAlpha",
  "shadowColor",
  "shadowBlur",
  "shadowOffsetX",
  "shadowOffsetY",
  "font",
  "textAlign",
  "textBaseline",
  "filter",
  "globalCompositeOperation",
  "letterSpacing",
] as const;

type StyleKey = (typeof STYLE_KEYS)[number];
type Styles = Record<StyleKey, string | number>;

const FONT_PX = /(\d+(?:\.\d+)?)px/;

const fontPx = (font: string): number => {
  const match = FONT_PX.exec(font);
  return match ? Number(match[1]) : 10;
};

export class FakeContext2D {
  readonly canvas: FakeCanvas;
  readonly calls: RecordedCall[] = [];
  fillStyle: string | number = "#000000";
  strokeStyle: string | number = "#000000";
  lineWidth: string | number = 1;
  globalAlpha: string | number = 1;
  shadowColor: string | number = "rgba(0, 0, 0, 0)";
  shadowBlur: string | number = 0;
  shadowOffsetX: string | number = 0;
  shadowOffsetY: string | number = 0;
  font: string | number = "10px sans-serif";
  textAlign: string | number = "start";
  textBaseline: string | number = "alphabetic";
  filter: string | number = "none";
  globalCompositeOperation: string | number = "source-over";
  letterSpacing: string | number = "0px";
  private matrix: Matrix = [...IDENTITY];
  private readonly stack: { matrix: Matrix; styles: Styles }[] = [];

  constructor(canvas: FakeCanvas) {
    this.canvas = canvas;
  }

  private styles(): Styles {
    const out = {} as Styles;
    for (const key of STYLE_KEYS) {
      out[key] = this[key];
    }
    return out;
  }

  private record(op: string, args: unknown[]): void {
    this.calls.push({
      op,
      args,
      state: {
        transform: [...this.matrix],
        alpha: Number(this.globalAlpha),
        shadowColor: String(this.shadowColor),
        shadowBlur: Number(this.shadowBlur),
        shadowOffsetX: Number(this.shadowOffsetX),
        shadowOffsetY: Number(this.shadowOffsetY),
        fillStyle: String(this.fillStyle),
        strokeStyle: String(this.strokeStyle),
        lineWidth: Number(this.lineWidth),
        font: String(this.font),
        textAlign: String(this.textAlign),
        filter: String(this.filter),
        composite: String(this.globalCompositeOperation),
      },
    });
  }

  /** Calls with the given op name, in order. */
  ops(op: string): RecordedCall[] {
    return this.calls.filter((c) => c.op === op);
  }

  save(): void {
    this.stack.push({ matrix: [...this.matrix], styles: this.styles() });
  }

  restore(): void {
    const top = this.stack.pop();
    if (!top) {
      return;
    }
    this.matrix = top.matrix;
    for (const key of STYLE_KEYS) {
      this[key] = top.styles[key];
    }
  }

  translate(x: number, y: number): void {
    this.matrix = multiply(this.matrix, [1, 0, 0, 1, x, y]);
  }

  scale(x: number, y: number): void {
    this.matrix = multiply(this.matrix, [x, 0, 0, y, 0, 0]);
  }

  rotate(angle: number): void {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    this.matrix = multiply(this.matrix, [c, s, -s, c, 0, 0]);
  }

  setTransform(
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number
  ): void {
    this.matrix = [a, b, c, d, e, f];
  }

  getTransform(): {
    a: number;
    b: number;
    c: number;
    d: number;
    e: number;
    f: number;
  } {
    const [a, b, c, d, e, f] = this.matrix;
    return { a, b, c, d, e, f };
  }

  beginPath(): void {
    this.record("beginPath", []);
  }
  moveTo(...args: number[]): void {
    this.record("moveTo", args);
  }
  lineTo(...args: number[]): void {
    this.record("lineTo", args);
  }
  arcTo(...args: number[]): void {
    this.record("arcTo", args);
  }
  closePath(): void {
    this.record("closePath", []);
  }
  rect(...args: number[]): void {
    this.record("rect", args);
  }
  roundRect(...args: unknown[]): void {
    this.record("roundRect", args);
  }
  ellipse(...args: number[]): void {
    this.record("ellipse", args);
  }
  fill(): void {
    this.record("fill", []);
  }
  stroke(): void {
    this.record("stroke", []);
  }
  clip(): void {
    this.record("clip", []);
  }
  strokeRect(...args: number[]): void {
    this.record("strokeRect", args);
  }
  fillText(...args: unknown[]): void {
    this.record("fillText", args);
  }
  strokeText(...args: unknown[]): void {
    this.record("strokeText", args);
  }

  clearRect(...args: number[]): void {
    this.record("clearRect", args);
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    this.record("fillRect", [x, y, w, h]);
  }

  measureText(text: string): TextMetrics {
    const px = fontPx(String(this.font));
    const spacing = Number.parseFloat(String(this.letterSpacing)) || 0;
    return {
      width: text.length * (px * 0.5 + spacing),
      fontBoundingBoxAscent: px * 0.8,
      fontBoundingBoxDescent: px * 0.2,
      actualBoundingBoxAscent: px * 0.7,
      actualBoundingBoxDescent: px * 0.1,
    } as TextMetrics;
  }

  drawImage(source: unknown, ...args: number[]): void {
    this.record("drawImage", [source, ...args]);
    const src = source as Partial<PixelSource>;
    if (!(src.pixels && src.width && src.height)) {
      return;
    }
    const full = src as PixelSource;
    let [sx, sy, sw, sh] = [0, 0, full.width, full.height];
    let [dx, dy, dw, dh] = [args[0], args[1], full.width, full.height];
    if (args.length === 4) {
      [dx, dy, dw, dh] = args;
    } else if (args.length === 8) {
      [sx, sy, sw, sh, dx, dy, dw, dh] = args;
    }
    this.rasterise(full, { sx, sy, sw, sh }, { dx, dy, dw, dh });
  }

  private rasterise(
    src: PixelSource,
    s: { sx: number; sy: number; sw: number; sh: number },
    d: { dx: number; dy: number; dw: number; dh: number }
  ): void {
    const [a, b, c, dd, e, f] = this.matrix;
    if (b !== 0 || c !== 0) {
      throw new Error("FakeContext2D rasterises axis-aligned transforms only");
    }
    const { width, height, pixels } = this.canvas;
    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) {
        const u = (px + 0.5 - e) / a;
        const v = (py + 0.5 - f) / dd;
        const fu = (u - d.dx) / d.dw;
        const fv = (v - d.dy) / d.dh;
        if (fu < 0 || fu >= 1 || fv < 0 || fv >= 1) {
          continue;
        }
        const ix = Math.min(src.width - 1, Math.floor(s.sx + fu * s.sw));
        const iy = Math.min(src.height - 1, Math.floor(s.sy + fv * s.sh));
        const from = (iy * src.width + ix) * 4;
        if (src.pixels[from + 3] === 0) {
          continue;
        }
        const to = (py * width + px) * 4;
        for (let k = 0; k < 4; k++) {
          pixels[to + k] = src.pixels[from + k];
        }
      }
    }
  }

  getImageData(x: number, y: number, w: number, h: number) {
    const data = new Uint8ClampedArray(w * h * 4);
    const { width, pixels } = this.canvas;
    for (let row = 0; row < h; row++) {
      const from = ((y + row) * width + x) * 4;
      data.set(pixels.subarray(from, from + w * 4), row * w * 4);
    }
    return { data, width: w, height: h };
  }

  putImageData(
    image: { data: Uint8ClampedArray; width: number; height: number },
    x: number,
    y: number
  ): void {
    this.record("putImageData", [x, y, image.width, image.height]);
    const { width, pixels } = this.canvas;
    for (let row = 0; row < image.height; row++) {
      const from = row * image.width * 4;
      pixels.set(
        image.data.subarray(from, from + image.width * 4),
        ((y + row) * width + x) * 4
      );
    }
  }
}

export class FakeCanvas {
  private w: number;
  private h: number;
  private buffer: Uint8ClampedArray;
  readonly ctx: FakeContext2D;

  constructor(width: number, height: number, pixels?: Uint8ClampedArray) {
    this.w = width;
    this.h = height;
    this.buffer = pixels ?? new Uint8ClampedArray(width * height * 4);
    this.ctx = new FakeContext2D(this);
  }

  get pixels(): Uint8ClampedArray {
    return this.buffer;
  }

  // Resizing clears the bitmap, as on a real canvas
  get width(): number {
    return this.w;
  }
  set width(value: number) {
    this.w = value;
    this.buffer = new Uint8ClampedArray(this.w * this.h * 4);
  }
  get height(): number {
    return this.h;
  }
  set height(value: number) {
    this.h = value;
    this.buffer = new Uint8ClampedArray(this.w * this.h * 4);
  }

  getContext(): FakeContext2D {
    return this.ctx;
  }

  toDataURL(type = "image/png"): string {
    return `data:${type};fake,${this.width}x${this.height}`;
  }

  /** As the DOM type the code under test expects. */
  asElement(): HTMLCanvasElement {
    return this as unknown as HTMLCanvasElement;
  }
}

/** A decoded image with known pixels (what loadImage resolves to). */
export const fakeImage = (
  width: number,
  height: number,
  pixels: Uint8ClampedArray
): CanvasImageSource =>
  ({
    width,
    height,
    naturalWidth: width,
    naturalHeight: height,
    pixels,
  }) as unknown as CanvasImageSource;

/** Deterministic opaque test pattern: every pixel a different colour. */
export const patternPixels = (
  width: number,
  height: number
): Uint8ClampedArray => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = (i * 37 + 20) % 256;
    data[i * 4 + 1] = (i * 91 + 60) % 256;
    data[i * 4 + 2] = (i * 53 + 140) % 256;
    data[i * 4 + 3] = 255;
  }
  return data;
};

/**
 * Install a fake `Image` and `document` (canvas + fonts) on globalThis, so code
 * paths that use the DOM directly run in bun. Returns the restore function.
 * `images` maps a src to its pixels; unknown sources fail to load.
 */
export const installFakeDom = (
  images: Map<
    string,
    { width: number; height: number; pixels: Uint8ClampedArray }
  >,
  fontLoads: string[] = []
): (() => void) => {
  const g = globalThis as Record<string, unknown>;
  const previous = { Image: g.Image, document: g.document };
  class FakeDomImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    crossOrigin = "";
    width = 0;
    height = 0;
    naturalWidth = 0;
    naturalHeight = 0;
    pixels: Uint8ClampedArray | undefined;
    set src(value: string) {
      const found = images.get(value);
      queueMicrotask(() => {
        if (!found) {
          this.onerror?.();
          return;
        }
        this.width = found.width;
        this.height = found.height;
        this.naturalWidth = found.width;
        this.naturalHeight = found.height;
        this.pixels = found.pixels;
        this.onload?.();
      });
    }
  }
  g.Image = FakeDomImage;
  g.document = {
    createElement: () => new FakeCanvas(1, 1),
    fonts: {
      load: (font: string) => {
        fontLoads.push(font);
        return Promise.resolve([]);
      },
    },
  };
  return () => {
    g.Image = previous.Image;
    g.document = previous.document;
  };
};
