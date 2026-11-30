import { create } from "zustand";
import { toggleId } from "@/lib/id-set";

interface SelectionState {
  isSelectionMode: boolean;
  selectedIds: Set<string>;
  toggleSelectionMode: () => void;
  toggleSelection: (id: string) => void;
  selectAll: (ids: string[]) => void;
  clearSelection: () => void;
  exitSelectionMode: () => void;
}

export const useSelectionStore = create<SelectionState>()((set) => ({
  isSelectionMode: false,
  selectedIds: new Set(),

  toggleSelectionMode: () =>
    set((state) => ({
      isSelectionMode: !state.isSelectionMode,
      selectedIds: state.isSelectionMode ? new Set() : state.selectedIds,
    })),

  toggleSelection: (id) =>
    set((state) => ({ selectedIds: toggleId(state.selectedIds, id) })),

  selectAll: (ids) => set({ selectedIds: new Set(ids) }),

  clearSelection: () => set({ selectedIds: new Set() }),

  exitSelectionMode: () =>
    set({ isSelectionMode: false, selectedIds: new Set() }),
}));
