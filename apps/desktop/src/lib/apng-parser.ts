import parseAPNG, { isNotAPNG } from "apng-js";

export interface ParsedAPNG {
  frames: string[]; // Data URLs for each frame
  delays: number[]; // Delay for each frame in ms
  width: number;
  height: number;
  isAnimated: boolean;
}

/** How long a still image shows, as one frame. */
const STILL_DELAY_MS = 100;
/** Where IHDR keeps the picture size: after the signature, length and type. */
const IHDR_WIDTH_OFFSET = 16;
const IHDR_HEIGHT_OFFSET = 20;

/**
 * Parse an APNG file and extract frames as data URLs.
 * Uses the apng-js player to properly render each frame.
 */
export async function parseAPNGFromUrl(url: string): Promise<ParsedAPNG> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch the image: ${response.status}`);
  }
  return parseAPNGFromBuffer(await response.arrayBuffer());
}

/**
 * Convert a Blob to a data URL
 */
function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/** A still PNG as one frame, at the size its header gives. */
async function stillImage(
  buffer: ArrayBuffer,
  size: { width: number; height: number },
  delay: number
): Promise<ParsedAPNG> {
  const blob = new Blob([buffer], { type: "image/png" });
  return {
    frames: [await blobToDataUrl(blob)],
    delays: [delay || STILL_DELAY_MS],
    width: size.width,
    height: size.height,
    isAnimated: false,
  };
}

/**
 * Parse APNG from an ArrayBuffer. A plain PNG (no animation chunk) comes back
 * as one still frame; anything that is not a PNG throws.
 */
export async function parseAPNGFromBuffer(
  buffer: ArrayBuffer
): Promise<ParsedAPNG> {
  const apng = parseAPNG(buffer);

  if (apng instanceof Error) {
    if (!isNotAPNG(apng)) {
      throw apng;
    }
    const header = new DataView(buffer);
    return stillImage(
      buffer,
      {
        width: header.getUint32(IHDR_WIDTH_OFFSET),
        height: header.getUint32(IHDR_HEIGHT_OFFSET),
      },
      STILL_DELAY_MS
    );
  }

  if (apng.frames.length <= 1) {
    return stillImage(buffer, apng, apng.frames[0]?.delay ?? STILL_DELAY_MS);
  }

  const canvas = document.createElement("canvas");
  canvas.width = apng.width;
  canvas.height = apng.height;
  const ctx = canvas.getContext("2d");

  if (!ctx) {
    throw new Error("Failed to get canvas context");
  }

  // The player does the frame compositing (dispose and blend operations).
  const player = await apng.getPlayer(ctx, false);

  const frames: string[] = [];
  const delays: number[] = [];

  for (const frame of apng.frames) {
    player.renderNextFrame();
    frames.push(canvas.toDataURL("image/png"));
    delays.push(frame.delay);
  }

  player.stop();

  return {
    frames,
    delays,
    width: apng.width,
    height: apng.height,
    isAnimated: true,
  };
}
