// The thumbnail part of a style on an open picture: first what it would
// change, then the changes as one undo step. The picture is drawn and
// measured on this computer.

import { renderLayersToCanvas } from "@/lib/canvas-renderer";
import type { EditorState } from "@/stores/use-editor-store";
import {
  planThumbnail,
  type ThumbnailPlan,
} from "@/studio/presets/edit-style/thumbnail-rule";
import type { ThumbnailRule } from "@/studio/presets/edit-style/types";
import { measureColour } from "@/studio/references/measure/colour";
import type { Pixels } from "@/studio/references/measure/pixels";
import type { ColourFinding } from "@/studio/references/types";

/** The size the thumbnails of a style are measured at. */
const LONGEST_SIDE = 640;
const UNDO_LABEL = "Thumbnail Style";

/** The part of the image editor this needs; tests bring their own. */
export type ThumbnailEditor = Pick<
  EditorState,
  "layers" | "canvasWidth" | "canvasHeight" | "pushHistory" | "updateLayersMap"
>;

/** Draws the page and gives its pixels, small. Needs a window. */
export const drawPage = async ({
  layers,
  canvasWidth,
  canvasHeight,
}: Pick<
  ThumbnailEditor,
  "layers" | "canvasWidth" | "canvasHeight"
>): Promise<Pixels> => {
  const page = document.createElement("canvas");
  page.width = canvasWidth;
  page.height = canvasHeight;
  await renderLayersToCanvas(layers, canvasWidth, canvasHeight, page);
  const scale = Math.min(
    1,
    LONGEST_SIDE / Math.max(1, canvasWidth, canvasHeight)
  );
  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.round(canvasWidth * scale));
  small.height = Math.max(1, Math.round(canvasHeight * scale));
  const context = small.getContext("2d", { willReadFrequently: true });
  if (!context) {
    throw new Error("The picture could not be drawn.");
  }
  context.drawImage(page, 0, 0, small.width, small.height);
  return context.getImageData(0, 0, small.width, small.height);
};

export interface ThumbnailPreview extends ThumbnailPlan {
  /** The layers the plan was made for. */
  layers: EditorState["layers"];
}

const lookOf = async (
  editor: ThumbnailEditor,
  draw: typeof drawPage
): Promise<ColourFinding> => {
  const colour = measureColour([await draw(editor)], [], null);
  if (!colour) {
    throw new Error("The picture could not be measured.");
  }
  return colour.value;
};

/** What the style would change. It changes nothing itself. */
export const previewThumbnailStyle = async (
  editor: ThumbnailEditor,
  rule: ThumbnailRule,
  draw: typeof drawPage = drawPage
): Promise<ThumbnailPreview> => {
  const { layers, canvasWidth: width, canvasHeight: height } = editor;
  const look = await lookOf(editor, draw);
  return { ...planThumbnail({ layers, width, height, look }, rule), layers };
};

/** One undo step; none at all when nothing changes. */
export const applyThumbnailPreview = (
  editor: ThumbnailEditor,
  { changes, layers }: ThumbnailPreview
): void => {
  if (editor.layers !== layers) {
    throw new Error("The picture changed in the meantime. Try again.");
  }
  if (Object.keys(changes).length > 0) {
    editor.pushHistory(UNDO_LABEL);
    editor.updateLayersMap(changes);
  }
};
