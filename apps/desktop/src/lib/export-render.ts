/**
 * Render one page for export at the chosen output size, and encode it.
 * Shared by the PNG, JPEG, WebP and PDF exports of the Export dialog.
 */
import {
  defaultCreateCanvas,
  type RenderLayersOptions,
  renderLayersToCanvas,
} from "@/lib/canvas-renderer";
import {
  type ExportFormat,
  fitSize,
  getOutputSize,
  type Size,
  wantsTransparentBackground,
} from "@/lib/export-options";
import type { CreateCanvas } from "@/lib/image-layer-composite";
import { drawWatermark } from "@/lib/watermark";
import type { Layer } from "@/stores/use-editor-store";

export interface RenderPageOptions {
  layers: Layer[];
  /** Canvas size of the design (layer units). */
  sourceSize: Size;
  /**
   * Pixel size of the file (resolution times pixel ratio). A design of another
   * shape gets the largest file of its own shape inside it, never stretched.
   */
  outputSize: Size;
  /** Make the canvas exactly `outputSize` (video needs even sides). */
  exactSize?: boolean;
  format: ExportFormat;
  transparentBackground: boolean;
  /** Draw the free-version badge on top (lib/watermark.ts). */
  watermark?: boolean;
  createCanvas?: CreateCanvas;
  /** Passed through to renderLayersToCanvas (tests inject image and font loading). */
  renderOptions?: Omit<RenderLayersOptions, "transparentBackground">;
}

/** Formats encoded without alpha: JPEG, and PDF whose pages are JPEG images. */
const needsMatte = (format: ExportFormat): boolean =>
  format === "jpeg" || format === "pdf";

/**
 * JPEG has no alpha: transparent pixels would encode as black. Paint white
 * under everything already drawn, like Canva (B38).
 */
export const applyJpegMatte = (canvas: HTMLCanvasElement): void => {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
};

/** A fresh canvas with the page drawn into it, in the page's own shape. */
export const renderPageForExport = async (
  options: RenderPageOptions
): Promise<HTMLCanvasElement> => {
  const { sourceSize, format } = options;
  const outputSize = options.exactSize
    ? options.outputSize
    : getOutputSize(fitSize(sourceSize, options.outputSize), 1);
  const canvas = (options.createCanvas ?? defaultCreateCanvas)(
    outputSize.width,
    outputSize.height
  );
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return canvas;
  }
  ctx.save();
  ctx.scale(
    outputSize.width / (sourceSize.width || outputSize.width),
    outputSize.height / (sourceSize.height || outputSize.height)
  );
  await renderLayersToCanvas(
    options.layers,
    sourceSize.width,
    sourceSize.height,
    canvas,
    {
      ...options.renderOptions,
      createCanvas: options.createCanvas ?? options.renderOptions?.createCanvas,
      transparentBackground: wantsTransparentBackground(
        format,
        options.transparentBackground
      ),
    }
  );
  ctx.restore();
  if (needsMatte(format)) {
    applyJpegMatte(canvas);
  }
  if (options.watermark) {
    drawWatermark(ctx);
  }
  return canvas;
};

/**
 * Encode the canvas (quality 0..1 for lossy formats). A web view that cannot
 * write a format gives a PNG instead (WebP on a Mac); that is an error here,
 * so a file never holds another format than its name says.
 */
export const canvasToBytes = (
  canvas: HTMLCanvasElement,
  mime: string,
  quality?: number
): Promise<Uint8Array> =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error(`Could not encode ${mime}`));
          return;
        }
        if (blob.type === "image/png" && mime !== "image/png") {
          const name = mime === "image/webp" ? "WebP" : mime;
          reject(
            new Error(`${name} cannot be written here. Choose PNG or JPEG.`)
          );
          return;
        }
        blob
          .arrayBuffer()
          .then((buffer) => resolve(new Uint8Array(buffer)))
          .catch(reject);
      },
      mime,
      mime === "image/png" ? undefined : quality
    );
  });
