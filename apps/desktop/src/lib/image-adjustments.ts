/**
 * One pixel pipeline for image adjustments (B35).
 *
 * The canvas (Konva, through a custom filter) and the exporter
 * (lib/canvas-renderer.ts) both call applyAdjustments, so a photo tuned on
 * screen exports with the same colours, blur and sharpening.
 *
 * Colour steps keep the formulas of the Konva filters the canvas used before
 * (Brighten, Contrast, HSL, Invert, Sepia, Grayscale, in that order), so
 * existing designs keep their on-screen look. Blur is a triangle kernel like
 * Konva's stack blur. Sharpen is a real unsharp mask (Konva's Enhance was a
 * histogram stretch, and the old exporter used a different kernel).
 *
 * Sizes are in layer units: `pixelScale` is the number of pixels per layer
 * unit in the buffer being filtered, so a blur of 10 looks the same in a
 * 1x canvas cache and in a 3x export.
 */
import { hasNoAdjustments } from "@/lib/adjustments";
import type { LayerAdjustments } from "@/stores/use-editor-store";

/** The parts of ImageData the pipeline reads and writes. */
export interface PixelBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Amount of the unsharp mask at sharpen = 1. */
const SHARPEN_GAIN = 2;
/** Radius (layer units) of the blur the unsharp mask subtracts. */
const SHARPEN_RADIUS = 1;

export const hasAdjustments = (adj: LayerAdjustments | undefined): boolean =>
  !!adj && !hasNoAdjustments(adj);

const brighten = (data: Uint8ClampedArray, brightness: number): void => {
  const add = (brightness / 100) * 255;
  for (let i = 0; i < data.length; i += 4) {
    data[i] += add;
    data[i + 1] += add;
    data[i + 2] += add;
  }
};

const contrastChannel = (v: number, k: number): number =>
  ((v / 255 - 0.5) * k + 0.5) * 255;

const contrast = (data: Uint8ClampedArray, amount: number): void => {
  const k = ((amount + 100) / 100) ** 2;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = contrastChannel(data[i], k);
    data[i + 1] = contrastChannel(data[i + 1], k);
    data[i + 2] = contrastChannel(data[i + 2], k);
  }
};

/** Konva HSL filter with luminance 0: a hue rotation and saturation matrix. */
const hueSaturation = (
  data: Uint8ClampedArray,
  hue: number,
  saturation: number
): void => {
  const s = 2 ** (saturation / 100);
  const h = (Math.abs(hue + 360) % 360) * (Math.PI / 180);
  const vsu = s * Math.cos(h);
  const vsw = s * Math.sin(h);
  const rr = 0.299 + 0.701 * vsu + 0.167 * vsw;
  const rg = 0.587 - 0.587 * vsu + 0.33 * vsw;
  const rb = 0.114 - 0.114 * vsu - 0.497 * vsw;
  const gr = 0.299 - 0.299 * vsu - 0.328 * vsw;
  const gg = 0.587 + 0.413 * vsu + 0.035 * vsw;
  const gb = 0.114 - 0.114 * vsu + 0.293 * vsw;
  const br = 0.299 - 0.3 * vsu + 1.25 * vsw;
  const bg = 0.587 - 0.586 * vsu - 1.05 * vsw;
  const bb = 0.114 + 0.886 * vsu - 0.2 * vsw;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    data[i] = rr * r + rg * g + rb * b;
    data[i + 1] = gr * r + gg * g + gb * b;
    data[i + 2] = br * r + bg * g + bb * b;
  }
};

const invert = (data: Uint8ClampedArray): void => {
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255 - data[i];
    data[i + 1] = 255 - data[i + 1];
    data[i + 2] = 255 - data[i + 2];
  }
};

const sepia = (data: Uint8ClampedArray): void => {
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    data[i] = r * 0.393 + g * 0.769 + b * 0.189;
    data[i + 1] = r * 0.349 + g * 0.686 + b * 0.168;
    data[i + 2] = r * 0.272 + g * 0.534 + b * 0.131;
  }
};

const grayscale = (data: Uint8ClampedArray): void => {
  for (let i = 0; i < data.length; i += 4) {
    const v = 0.34 * data[i] + 0.5 * data[i + 1] + 0.16 * data[i + 2];
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
  }
};

/**
 * One box pass of radius r along rows (horizontal) or columns, edges clamped.
 * Works on premultiplied float channels so transparent pixels do not darken
 * the edges.
 */
const boxPass = (
  src: Float32Array,
  dst: Float32Array,
  width: number,
  height: number,
  r: number,
  horizontal: boolean
): void => {
  const lines = horizontal ? height : width;
  const len = horizontal ? width : height;
  const step = horizontal ? 4 : width * 4;
  const norm = 1 / (2 * r + 1);
  for (let line = 0; line < lines; line++) {
    const base = horizontal ? line * width * 4 : line * 4;
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) {
        const idx = Math.min(len - 1, Math.max(0, k));
        sum += src[base + idx * step + c];
      }
      for (let i = 0; i < len; i++) {
        dst[base + i * step + c] = sum * norm;
        const out = Math.max(0, i - r);
        const inn = Math.min(len - 1, i + r + 1);
        sum += src[base + inn * step + c] - src[base + out * step + c];
      }
    }
  }
};

/** Blurred copy (premultiplied floats) of the buffer, triangle kernel. */
const blurredPremultiplied = (
  buf: PixelBuffer,
  boxRadius: number,
  passes: number
): Float32Array => {
  const { data, width, height } = buf;
  const a = new Float32Array(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3] / 255;
    a[i] = data[i] * alpha;
    a[i + 1] = data[i + 1] * alpha;
    a[i + 2] = data[i + 2] * alpha;
    a[i + 3] = data[i + 3];
  }
  const b = new Float32Array(data.length);
  for (let p = 0; p < passes; p++) {
    boxPass(a, b, width, height, boxRadius, true);
    boxPass(b, a, width, height, boxRadius, false);
  }
  // a holds the result after the last vertical pass
  return a;
};

const writeUnpremultiplied = (
  data: Uint8ClampedArray,
  src: Float32Array
): void => {
  for (let i = 0; i < data.length; i += 4) {
    const alpha = src[i + 3];
    const k = alpha > 0 ? 255 / alpha : 0;
    data[i] = src[i] * k;
    data[i + 1] = src[i + 1] * k;
    data[i + 2] = src[i + 2] * k;
    data[i + 3] = alpha;
  }
};

/**
 * Blur with radius `radius` pixels: two box passes of half the radius give a
 * triangle kernel of the full radius, the same weights as a stack blur.
 */
export const blurPixels = (buf: PixelBuffer, radius: number): void => {
  const boxRadius = Math.round(radius / 2);
  if (boxRadius < 1 || buf.width < 1 || buf.height < 1) {
    return;
  }
  writeUnpremultiplied(buf.data, blurredPremultiplied(buf, boxRadius, 2));
};

/** Unsharp mask: out = in + amount * (in - blur(in)), colour channels only. */
export const sharpenPixels = (
  buf: PixelBuffer,
  amount: number,
  radius: number
): void => {
  if (amount <= 0 || buf.width < 3 || buf.height < 3) {
    return;
  }
  const boxRadius = Math.max(1, Math.round(radius));
  const blurred = blurredPremultiplied(buf, boxRadius, 1);
  const { data } = buf;
  for (let i = 0; i < data.length; i += 4) {
    const alpha = blurred[i + 3];
    const k = alpha > 0 ? 255 / alpha : 0;
    for (let c = 0; c < 3; c++) {
      const v = data[i + c];
      data[i + c] = v + amount * (v - blurred[i + c] * k);
    }
  }
};

/**
 * Apply every adjustment to the buffer in place. `pixelScale` = buffer pixels
 * per layer unit (blur and sharpen radii scale with it).
 */
export const applyAdjustments = (
  buf: PixelBuffer,
  adj: LayerAdjustments | undefined,
  pixelScale = 1
): void => {
  if (!(adj && hasAdjustments(adj))) {
    return;
  }
  const { data } = buf;
  if (adj.brightness !== 0) {
    brighten(data, adj.brightness);
  }
  if (adj.contrast !== 0) {
    contrast(data, adj.contrast);
  }
  if (adj.hue !== 0 || adj.saturation !== 0) {
    hueSaturation(data, adj.hue, adj.saturation);
  }
  if (adj.blur > 0) {
    blurPixels(buf, adj.blur * pixelScale);
  }
  if (adj.invert) {
    invert(data);
  }
  if (adj.sepia) {
    sepia(data);
  }
  if (adj.grayscale) {
    grayscale(data);
  }
  const sharpen = adj.sharpen ?? 0;
  if (sharpen > 0) {
    sharpenPixels(buf, sharpen * SHARPEN_GAIN, SHARPEN_RADIUS * pixelScale);
  }
};

/**
 * A Konva filter running the shared pipeline. Konva calls it with the
 * node's cache, which is `pixelScale` pixels per layer unit (cache()
 * defaults to pixelRatio 1).
 */
export const createAdjustmentFilter =
  (adj: LayerAdjustments, pixelScale = 1) =>
  (imageData: PixelBuffer): void => {
    applyAdjustments(imageData, adj, pixelScale);
  };
