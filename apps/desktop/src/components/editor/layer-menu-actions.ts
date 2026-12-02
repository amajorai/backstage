/**
 * Actions of the canvas right-click menu that only need the editor store.
 * Data, not JSX, so each one is tested through a real store and the menu in
 * KonvaCanvas only maps them to buttons.
 */
import type { EditorState } from "@/stores/use-editor-store";

export interface LayerMenuAction {
  label: string;
  /** Runs on the store's current state for the right-clicked layer. */
  run: (state: EditorState, layerId: string) => void;
}

/**
 * Stacking order. Every step works on the layer's unit among its siblings,
 * so a layer inside a group stays in its group and a group moves whole (B9).
 */
export const ARRANGE_MENU_ACTIONS: readonly LayerMenuAction[] = [
  {
    label: "Bring to Front",
    run: (state, id) => state.arrangeLayer(id, "front"),
  },
  { label: "Move Forward", run: (state, id) => state.moveLayer(id, "up") },
  { label: "Move Backward", run: (state, id) => state.moveLayer(id, "down") },
  {
    label: "Send to Back",
    run: (state, id) => state.arrangeLayer(id, "back"),
  },
];
