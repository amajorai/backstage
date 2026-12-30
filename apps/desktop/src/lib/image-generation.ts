// What is sent to the image model: the pictures and the text around the prompt.
import { renderLayersToCanvas } from "@/lib/canvas-renderer";
import type { Layer } from "@/stores/use-editor-store";

export interface GeneratedImage {
  index: number;
  url: string;
}

export interface CanvasSize {
  height: number;
  width: number;
}

export async function renderToDataUrl(
  layers: Layer[],
  { height, width }: CanvasSize
): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  await renderLayersToCanvas(layers, width, height, canvas);
  return canvas.toDataURL("image/png");
}

/** The text put before the prompt, from what else is sent along. */
export function buildAutoPrompt({
  hasRemix,
  hasCharacterSet,
  hasInputImages,
}: {
  hasRemix: boolean;
  hasCharacterSet: boolean;
  hasInputImages: boolean;
}): string {
  const parts: string[] = [];
  if (hasRemix) {
    parts.push(
      "Create a new image inspired by this thumbnail. Reimagine it with a fresh, creative take while preserving the core theme and visual style."
    );
  }
  if (hasInputImages && !hasRemix) {
    parts.push(
      "Use the provided image(s) as a visual reference for style and composition."
    );
  }
  if (hasCharacterSet) {
    parts.push(
      "Maintain the exact character appearance, features, and style from the character reference images provided."
    );
  }
  return parts.join(" ");
}
