declare module "gifenc" {
  /** Colour key format used by quantize and applyPalette. */
  type GifencFormat = "rgb565" | "rgb444" | "rgba4444";

  /** One palette entry: [r, g, b] or [r, g, b, a], each 0 to 255. */
  type GifencColor = number[];

  interface QuantizeOptions {
    format?: GifencFormat;
    clearAlpha?: boolean;
    clearAlphaColor?: number;
    clearAlphaThreshold?: number;
    oneBitAlpha?: boolean | number;
    useSqrt?: boolean;
  }

  interface WriteFrameOptions {
    palette?: GifencColor[] | null;
    /** Frame delay in milliseconds as gifenc expects; it writes delay / 10. */
    delay?: number;
    transparent?: boolean;
    transparentIndex?: number;
    repeat?: number;
    colorDepth?: number;
    dispose?: number;
    first?: boolean;
  }

  interface GifEncoderInstance {
    reset(): void;
    finish(): void;
    bytes(): Uint8Array<ArrayBuffer>;
    bytesView(): Uint8Array<ArrayBuffer>;
    writeHeader(): void;
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      options?: WriteFrameOptions
    ): void;
  }

  interface GifEncoderOptions {
    initialCapacity?: number;
    auto?: boolean;
  }

  /**
   * Reduces RGBA pixels (4 bytes per pixel, read as a Uint32Array) to at most
   * maxColors palette entries.
   */
  export function quantize(
    rgba: Uint8Array | Uint8ClampedArray,
    maxColors: number,
    options?: QuantizeOptions
  ): GifencColor[];

  /** Maps RGBA pixels (4 bytes per pixel) to indices into the palette. */
  export function applyPalette(
    rgba: Uint8Array | Uint8ClampedArray,
    palette: GifencColor[],
    format?: GifencFormat
  ): Uint8Array;

  export function GIFEncoder(options?: GifEncoderOptions): GifEncoderInstance;

  export default GIFEncoder;
}
