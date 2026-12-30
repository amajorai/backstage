function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve(img);
    };
    img.onerror = () => reject(new Error("Failed to load image data URL"));
    img.src = dataUrl;
  });
}

function getScaledDimensions(
  width: number,
  height: number,
  maxDimension?: number
): { width: number; height: number } {
  if (!maxDimension || Math.max(width, height) <= maxDimension) {
    return { width, height };
  }

  if (width > height) {
    return {
      width: maxDimension,
      height: Math.round((height * maxDimension) / width),
    };
  }

  return {
    width: Math.round((width * maxDimension) / height),
    height: maxDimension,
  };
}

/** Rows read at a time, so a very large picture is not in memory twice. */
const OPAQUE_SCAN_ROWS = 256;

/** Whether no pixel is see-through. False when the pixels cannot be read. */
function isOpaque(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): boolean {
  try {
    for (let top = 0; top < height; top += OPAQUE_SCAN_ROWS) {
      const rows = Math.min(OPAQUE_SCAN_ROWS, height - top);
      const { data } = ctx.getImageData(0, top, width, rows);
      for (let alpha = 3; alpha < data.length; alpha += 4) {
        if (data[alpha] !== 255) {
          return false;
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * The canvas as WebP. When it cannot be written as WebP (the macOS webview has
 * no encoder, and WebP ends at 16383 pixels a side) an opaque picture becomes
 * a JPEG, and one with transparency a PNG.
 */
function encodeCanvas(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  quality: number
): string {
  const encoded = canvas.toDataURL("image/webp", quality);
  if (encoded.startsWith("data:image/webp;base64,")) {
    return encoded;
  }
  const type = isOpaque(ctx, canvas.width, canvas.height)
    ? "image/jpeg"
    : "image/png";
  const fallback = canvas.toDataURL(type, quality);
  if (!fallback.startsWith(`data:${type};base64,`)) {
    throw new Error("Failed to encode image");
  }
  return fallback;
}

/** The image compressed, and made smaller when it is over `maxDimension`. */
export async function encodeImage(
  dataUrl: string,
  quality: number,
  maxDimension?: number
): Promise<string> {
  const img = await loadImage(dataUrl);
  const dimensions = getScaledDimensions(img.width, img.height, maxDimension);

  const canvas = document.createElement("canvas");
  canvas.width = dimensions.width;
  canvas.height = dimensions.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not get canvas context");
  }

  ctx.drawImage(img, 0, 0, dimensions.width, dimensions.height);
  return encodeCanvas(canvas, ctx, quality);
}
