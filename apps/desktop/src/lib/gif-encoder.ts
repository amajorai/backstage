import { applyPalette, GIFEncoder, quantize } from "gifenc";

export interface GifExportOptions {
  width: number;
  height: number;
  fps?: number;
  quality?: number; // 1-30, lower is better quality
}

/** A frame of an export and how long it shows, in milliseconds. */
export interface CanvasFrame {
  canvas: HTMLCanvasElement;
  delay: number;
}

/**
 * The frames of an export in order. An encoder is done with a frame before it
 * asks for the next one, which empties the canvas of the last one.
 */
export type CanvasFrames = AsyncIterable<CanvasFrame> | Iterable<CanvasFrame>;

/**
 * Create a GIF encoder for exporting animated content
 */
export function createGifEncoder(options: GifExportOptions) {
  const { width, height } = options;
  const gif = GIFEncoder();

  return {
    /**
     * Add a frame to the GIF
     * @param canvas - Canvas element with the frame content
     * @param delay - Delay in milliseconds for this frame
     */
    addFrame(canvas: HTMLCanvasElement, delay: number) {
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        return;
      }

      // gifenc reads pixels as RGBA (4 bytes each, viewed as a Uint32Array),
      // so the canvas data goes in as it is. Packing it to RGB first gave
      // wrong colours and a short index array, and threw a RangeError when
      // width * height * 3 was not a multiple of 4.
      const { data } = ctx.getImageData(0, 0, width, height);

      // Quantize to 256 colors
      const palette = quantize(data, 256);
      const index = applyPalette(data, palette);

      // gifenc takes the delay in milliseconds and writes delay / 10
      // centiseconds itself; dividing here as well made GIFs play 10x fast.
      gif.writeFrame(index, width, height, {
        palette,
        delay,
        transparent: false,
      });
    },

    /**
     * Finish encoding and get the raw bytes of the GIF
     */
    getBytes(): Uint8Array {
      gif.finish();
      return gif.bytesView();
    },
  };
}

/**
 * Export a sequence of canvas frames as a GIF
 */
export async function exportCanvasFramesToGif(
  frames: CanvasFrames,
  options: GifExportOptions
): Promise<Uint8Array> {
  const encoder = createGifEncoder(options);

  // A GIF counts in hundredths of a second. Rounding every delay by itself
  // made 15 fps play 5% slow and 30 fps 10% fast; rounding the moment each
  // frame ends keeps the whole file at its length.
  let time = 0;
  let writtenCs = 0;
  for await (const frame of frames) {
    time += frame.delay;
    const endCs = Math.round(time / 10);
    encoder.addFrame(frame.canvas, (endCs - writtenCs) * 10);
    writtenCs = endCs;
  }

  return encoder.getBytes();
}
