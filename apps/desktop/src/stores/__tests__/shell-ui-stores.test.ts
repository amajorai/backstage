import { afterEach, describe, expect, test } from "bun:test";
import { useGalleryUIStore } from "@/stores/use-gallery-ui-store";
import { useNavigationStore } from "@/stores/use-navigation-store";
import { useSelectionStore } from "@/stores/use-selection-store";

// The small in-memory stores of the app shell: page requests from outside
// the router, multi select in the gallery, and the gallery's view state.

const blank = {
  navigation: useNavigationStore.getState(),
  selection: useSelectionStore.getState(),
  galleryUi: useGalleryUIStore.getState(),
};

afterEach(() => {
  useNavigationStore.setState(blank.navigation, true);
  useSelectionStore.setState(blank.selection, true);
  useGalleryUIStore.setState(blank.galleryUi, true);
});

describe("navigation store", () => {
  const nav = () => useNavigationStore.getState();

  test("a page request waits until the shell clears it", () => {
    expect(nav().pendingPage).toBeNull();
    nav().navigateTo("trash");
    nav().navigateTo("settings");
    expect(nav().pendingPage).toBe("settings");
    nav().clearPending();
    expect(nav().pendingPage).toBeNull();
  });
});

describe("selection store", () => {
  const selection = () => useSelectionStore.getState();
  const ids = () => [...selection().selectedIds].sort();

  test("toggling an id adds it, toggling again removes it", () => {
    selection().toggleSelection("a");
    selection().toggleSelection("b");
    selection().toggleSelection("a");
    expect(ids()).toEqual(["b"]);
  });

  test("each change makes a new set, so subscribers see it", () => {
    const before = selection().selectedIds;
    selection().toggleSelection("a");
    expect(selection().selectedIds).not.toBe(before);
    expect(before.size).toBe(0);
  });

  test("entering selection mode keeps the picks, leaving it drops them", () => {
    selection().selectAll(["a", "b"]);
    selection().toggleSelectionMode();
    expect(selection().isSelectionMode).toBe(true);
    expect(ids()).toEqual(["a", "b"]);

    selection().toggleSelectionMode();
    expect(selection().isSelectionMode).toBe(false);
    expect(ids()).toEqual([]);
  });

  test("select all replaces the picks; clear and exit empty them", () => {
    selection().toggleSelection("old");
    selection().selectAll(["a", "b", "a"]);
    expect(ids()).toEqual(["a", "b"]);

    selection().clearSelection();
    expect(ids()).toEqual([]);

    selection().toggleSelectionMode();
    selection().toggleSelection("c");
    selection().exitSelectionMode();
    expect(selection().isSelectionMode).toBe(false);
    expect(ids()).toEqual([]);
  });
});

describe("gallery UI store", () => {
  const ui = () => useGalleryUIStore.getState();

  test("starts in text search with nothing filtered or chosen", () => {
    expect(ui()).toMatchObject({
      searchMode: "text",
      searchQuery: "",
      semanticResultIds: null,
      isSemanticSearching: false,
      selectedFolderId: null,
      lastClickedIndex: null,
      filteredIds: [],
      filteredCount: 0,
      scrollOffset: 0,
      gridSnapshot: null,
      bulkMoveFolderOpen: false,
    });
  });

  test("every setter writes only its own field", () => {
    const setters: [keyof typeof blank.galleryUi, string, unknown][] = [
      ["lastClickedIndex", "setLastClickedIndex", 4],
      ["scrollOffset", "setScrollOffset", 320],
      ["gridSnapshot", "setGridSnapshot", { ranges: [], scrollTop: 10 }],
      ["searchQuery", "setSearchQuery", "cats"],
      ["filteredCount", "setFilteredCount", 2],
      ["filteredIds", "setFilteredIds", ["a", "b"]],
      ["selectedFolderId", "setSelectedFolderId", "folder-1"],
      ["bulkMoveFolderOpen", "setBulkMoveFolderOpen", true],
      ["searchMode", "setSearchMode", "semantic"],
      ["semanticResultIds", "setSemanticResultIds", ["b"]],
      ["isSemanticSearching", "setIsSemanticSearching", true],
      [
        "semanticError",
        "setSemanticError",
        { message: "No connection", offline: true },
      ],
    ];
    for (const [field, setter, value] of setters) {
      useGalleryUIStore.setState(blank.galleryUi, true);
      const before = { ...ui() };
      (ui()[setter as keyof typeof blank.galleryUi] as (v: unknown) => void)(
        value
      );
      expect({ ...ui() }).toEqual({ ...before, [field]: value });
    }
  });

  test("try again counts up so the same query is searched once more", () => {
    expect(ui().semanticRetries).toBe(0);
    ui().retrySemanticSearch();
    ui().retrySemanticSearch();
    expect(ui().semanticRetries).toBe(2);
  });
});
