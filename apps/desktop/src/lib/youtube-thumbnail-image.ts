// Turns any picture the user picks (a project export, a PNG or WebP file of
// any size) into what YouTube's thumbnail upload takes: a JPEG of at most
// 1280 by 720 pixels and under 2 MB. Also makes a small copy for the upload
// history, so the history shows the picture that was sent rather than
// whatever YouTube serves today.

/** YouTube refuses thumbnails over 2 MB. */
export const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;
const MAX_WIDTH = 1280;
const MAX_HEIGHT = 720;
const HISTORY_WIDTH = 320;
const QUALITIES = [0.92, 0.85, 0.75, 0.6];

/** The largest size that fits in `maxWidth` x `maxHeight` keeping the shape. */
export function fitWithin(
  width: number,
  height: number,
  maxWidth: number,
  maxHeight: number
): { width: number; height: number } {
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function draw(
  bitmap: ImageBitmap,
  width: number,
  height: number
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("This system cannot draw images");
  }
  // JPEG has no transparency: transparent parts become black, as YouTube
  // shows them.
  context.fillStyle = "#000";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  return canvas;
}

const toJpeg = (canvas: HTMLCanvasElement, quality: number): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Encoding failed"))),
      "image/jpeg",
      quality
    );
  });

export interface PreparedThumbnail {
  /** The JPEG to upload. */
  upload: Blob;
  /** A small JPEG data URL of the same picture, for the upload history. */
  historyPreview: string;
}

/** Makes a picture ready for YouTube; throws when it cannot be read. */
export async function prepareThumbnail(
  source: Blob
): Promise<PreparedThumbnail> {
  const bitmap = await createImageBitmap(source);
  try {
    const size = fitWithin(bitmap.width, bitmap.height, MAX_WIDTH, MAX_HEIGHT);
    const canvas = draw(bitmap, size.width, size.height);
    let upload: Blob | null = null;
    for (const quality of QUALITIES) {
      upload = await toJpeg(canvas, quality);
      if (upload.size <= MAX_THUMBNAIL_BYTES) {
        break;
      }
    }
    if (!upload || upload.size > MAX_THUMBNAIL_BYTES) {
      throw new Error("The picture stays over 2 MB");
    }
    const small = fitWithin(
      bitmap.width,
      bitmap.height,
      HISTORY_WIDTH,
      HISTORY_WIDTH
    );
    const historyPreview = draw(bitmap, small.width, small.height).toDataURL(
      "image/jpeg",
      0.8
    );
    return { upload, historyPreview };
  } finally {
    bitmap.close();
  }
}
