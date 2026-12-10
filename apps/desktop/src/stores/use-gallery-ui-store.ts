import type { GridStateSnapshot } from "react-virtuoso";
import { create } from "zustand";

export type SearchMode = "text" | "semantic";

/** Why the last semantic search could not run. */
export interface SemanticSearchError {
  message: string;
  /** It ran on an AI provider while this device was offline. */
  offline: boolean;
}

interface GalleryUIState {
  lastClickedIndex: number | null;
  setLastClickedIndex: (index: number | null) => void;
  scrollOffset: number;
  setScrollOffset: (offset: number) => void;
  gridSnapshot: GridStateSnapshot | null;
  setGridSnapshot: (snapshot: GridStateSnapshot | null) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  filteredCount: number;
  setFilteredCount: (count: number) => void;
  filteredIds: string[];
  setFilteredIds: (ids: string[]) => void;
  selectedFolderId: string | null;
  setSelectedFolderId: (id: string | null) => void;
  bulkMoveFolderOpen: boolean;
  setBulkMoveFolderOpen: (open: boolean) => void;
  // Semantic search
  searchMode: SearchMode;
  setSearchMode: (mode: SearchMode) => void;
  semanticResultIds: string[] | null;
  setSemanticResultIds: (ids: string[] | null) => void;
  isSemanticSearching: boolean;
  setIsSemanticSearching: (v: boolean) => void;
  /** Why the last semantic search could not run, shown instead of "No results". */
  semanticError: SemanticSearchError | null;
  setSemanticError: (error: SemanticSearchError | null) => void;
  /** Goes up on "Try again", so the same query is searched once more. */
  semanticRetries: number;
  retrySemanticSearch: () => void;
}

export const useGalleryUIStore = create<GalleryUIState>()((set) => ({
  lastClickedIndex: null,
  setLastClickedIndex: (index) => set({ lastClickedIndex: index }),
  scrollOffset: 0,
  setScrollOffset: (offset) => set({ scrollOffset: offset }),
  gridSnapshot: null,
  setGridSnapshot: (snapshot) => set({ gridSnapshot: snapshot }),
  searchQuery: "",
  setSearchQuery: (query) => set({ searchQuery: query }),
  filteredCount: 0,
  setFilteredCount: (count) => set({ filteredCount: count }),
  filteredIds: [],
  setFilteredIds: (ids) => set({ filteredIds: ids }),
  selectedFolderId: null,
  setSelectedFolderId: (id) => set({ selectedFolderId: id }),
  bulkMoveFolderOpen: false,
  setBulkMoveFolderOpen: (open) => set({ bulkMoveFolderOpen: open }),
  searchMode: "text",
  setSearchMode: (mode) => set({ searchMode: mode }),
  semanticResultIds: null,
  setSemanticResultIds: (ids) => set({ semanticResultIds: ids }),
  isSemanticSearching: false,
  setIsSemanticSearching: (v) => set({ isSemanticSearching: v }),
  semanticError: null,
  setSemanticError: (error) => set({ semanticError: error }),
  semanticRetries: 0,
  retrySemanticSearch: () =>
    set((state) => ({ semanticRetries: state.semanticRetries + 1 })),
}));
