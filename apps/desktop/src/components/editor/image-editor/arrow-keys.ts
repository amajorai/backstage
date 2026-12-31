import type { EditorState } from "@/stores/use-editor-store";

/**
 * Whether the arrow keys move the selected layers now. If not, they are free
 * for the generated images beside the canvas.
 */
export const arrowKeysMoveLayers = ({
  activeLayerIds,
  activeTool,
}: Pick<EditorState, "activeLayerIds" | "activeTool">): boolean =>
  activeLayerIds.length > 0 && activeTool === "select";
