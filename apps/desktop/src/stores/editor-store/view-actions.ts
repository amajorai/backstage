// The selection, the tools with their settings, rulers and guides.
import type {
  EditorGet,
  EditorSet,
  EditorState,
} from "@/stores/editor-store/types";

type ViewActions = Pick<
  EditorState,
  | "addGuide"
  | "moveGuide"
  | "removeGuide"
  | "setActiveLayers"
  | "setActiveTool"
  | "setBrushColor"
  | "setBrushOpacity"
  | "setBrushSize"
  | "setMagicSelectTolerance"
  | "setSelectActiveLayerOnly"
  | "toggleGrid"
  | "toggleLayerSelection"
  | "toggleRulers"
>;

export function createViewActions(set: EditorSet, get: EditorGet): ViewActions {
  /** Changes the guides of one direction, as one undo step. */
  const editGuides = (
    verb: "Add" | "Move" | "Remove",
    type: "h" | "v",
    edit: (positions: number[]) => number[]
  ) => {
    get().pushHistory(`${verb} ${type === "h" ? "H" : "V"} Guide`);
    set(({ userGuides }) => ({
      userGuides: { ...userGuides, [type]: edit(userGuides[type]) },
    }));
  };

  return {
    toggleRulers: () => set((s) => ({ showRulers: !s.showRulers })),
    toggleGrid: () => set((s) => ({ showGrid: !s.showGrid })),

    addGuide: (type, position) =>
      editGuides("Add", type, (positions) => [...positions, position]),
    moveGuide: (type, index, position) =>
      editGuides("Move", type, (positions) =>
        positions.map((p, i) => (i === index ? position : p))
      ),
    removeGuide: (type, index) =>
      editGuides("Remove", type, (positions) =>
        positions.filter((_, i) => i !== index)
      ),

    setActiveLayers: (ids) => set({ activeLayerIds: ids }),
    toggleLayerSelection: (id) =>
      set(({ activeLayerIds }) => ({
        activeLayerIds: activeLayerIds.includes(id)
          ? activeLayerIds.filter((i) => i !== id)
          : [...activeLayerIds, id],
      })),

    setActiveTool: (tool) => set({ activeTool: tool }),
    setBrushSize: (size) => set({ brushSize: size }),
    setBrushColor: (color) => set({ brushColor: color }),
    setBrushOpacity: (opacity) => set({ brushOpacity: opacity }),
    setMagicSelectTolerance: (tolerance) =>
      set({ magicSelectTolerance: tolerance }),
    setSelectActiveLayerOnly: (value) => set({ selectActiveLayerOnly: value }),
  };
}
