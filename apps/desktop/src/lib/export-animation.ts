// What the moving pictures of a page show at a moment of a GIF or MP4 export.
import { getExportLayers } from "@/lib/export-layers";
import type { AnimatedImageLayer, Layer } from "@/stores/use-editor-store";

/** Length of the file when nothing on the page moves. */
export const STILL_DURATION_MS = 2000;

const durationOf = (layer: AnimatedImageLayer): number =>
  layer.delays.reduce((a, b) => a + b, 0);

/** Long enough for every moving picture on the page to play once. */
export function animationDuration(layers: readonly Layer[]): number {
  let longest = 0;
  for (const layer of getExportLayers(layers)) {
    if (layer.type === "animated-image") {
      longest = Math.max(longest, durationOf(layer));
    }
  }
  return longest || STILL_DURATION_MS;
}

/** The picture an animated layer shows at a moment; it starts over at the end. */
export function frameAt(layer: AnimatedImageLayer, time: number): string {
  const total = durationOf(layer);
  const moment = total ? time % total : 0;
  let accumulated = 0;
  for (const [i, delay] of layer.delays.entries()) {
    accumulated += delay;
    if (moment < accumulated) {
      return layer.frames[i];
    }
  }
  return layer.frames[0];
}
