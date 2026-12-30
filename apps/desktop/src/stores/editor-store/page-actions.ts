// Adding, removing and ordering pages, and the size of the canvas.
import { newBackground } from "@/stores/editor-store/page-layers";
import type {
  EditorGet,
  EditorSet,
  EditorState,
  Layer,
  Page,
} from "@/stores/editor-store/types";

type PageActions = Pick<
  EditorState,
  | "_syncLayers"
  | "addPage"
  | "duplicatePage"
  | "removePage"
  | "reorderPages"
  | "reset"
  | "setActivePage"
  | "setCanvasSize"
>;

/** A copy of the layers with new ids; children follow their group's new id (B8). */
function copyLayers(layers: Layer[]): Layer[] {
  const idMap = new Map(layers.map((l) => [l.id, crypto.randomUUID()]));
  return (JSON.parse(JSON.stringify(layers)) as Layer[]).map((l) => {
    const groupId = l.groupId && idMap.get(l.groupId);
    return {
      ...l,
      id: idMap.get(l.id) ?? crypto.randomUUID(),
      ...(groupId ? { groupId } : {}),
    } as Layer;
  });
}

/** Where the page on screen is after another page moved. */
function activeAfterMove(active: number, from: number, to: number): number {
  if (active === from) {
    return to;
  }
  if (active > from && active <= to) {
    return active - 1;
  }
  return active < from && active >= to ? active + 1 : active;
}

export function createPageActions(set: EditorSet, get: EditorGet): PageActions {
  /** Shows a page with nothing selected. */
  const show = (pages: Page[], index: number) =>
    set({
      pages,
      activePageIndex: index,
      layers: pages[index].layers,
      activeLayerIds: [],
    });

  return {
    _syncLayers: (pages, activeIndex) =>
      set({
        pages,
        activePageIndex: activeIndex,
        layers: pages[activeIndex]?.layers || [],
      }),

    addPage: () => {
      get().pushHistory("Add Page");
      const { canvasHeight, canvasWidth, pages } = get();
      const page: Page = {
        id: crypto.randomUUID(),
        layers: [newBackground(canvasWidth, canvasHeight)],
      };
      show([...pages, page], pages.length);
    },

    removePage: (index) => {
      const { activePageIndex, pages } = get();
      if (pages.length <= 1) {
        return; // Cannot remove last page
      }
      get().pushHistory("Remove Page");
      const isBeforeActive = index <= activePageIndex;
      show(
        pages.filter((_, i) => i !== index),
        isBeforeActive ? Math.max(0, activePageIndex - 1) : activePageIndex
      );
    },

    setActivePage: (index) => {
      const { pages } = get();
      if (pages[index]) {
        show(pages, index);
      }
    },

    duplicatePage: (index) => {
      const { pages } = get();
      const source = pages[index];
      if (!source) {
        return;
      }
      get().pushHistory("Duplicate Page");
      const page: Page = {
        id: crypto.randomUUID(),
        layers: copyLayers(source.layers),
      };
      show(
        [...pages.slice(0, index + 1), page, ...pages.slice(index + 1)],
        index + 1
      );
    },

    reorderPages: (fromIndex, toIndex) => {
      get().pushHistory("Reorder Pages");
      const { activePageIndex, pages } = get();
      const newPages = [...pages];
      const [moved] = newPages.splice(fromIndex, 1);
      newPages.splice(toIndex, 0, moved);
      const newActiveIndex = activeAfterMove(
        activePageIndex,
        fromIndex,
        toIndex
      );
      set({
        pages: newPages,
        activePageIndex: newActiveIndex,
        layers: newPages[newActiveIndex].layers,
      });
    },

    setCanvasSize: (width, height) => {
      get().pushHistory("Resize Canvas");
      const { activePageIndex, pages } = get();
      const newPages = pages.map((page) => ({
        ...page,
        layers: page.layers.map((layer) =>
          layer.name === "Background" &&
          layer.type === "shape" &&
          layer.x === 0 &&
          layer.y === 0
            ? { ...layer, width, height }
            : layer
        ),
      }));
      set({
        canvasWidth: width,
        canvasHeight: height,
        pages: newPages,
        layers: newPages[activePageIndex].layers,
      });
    },

    reset: () => {
      const { canvasHeight, canvasWidth } = get();
      const layers = [newBackground(canvasWidth, canvasHeight)];
      set({
        pages: [{ id: crypto.randomUUID(), layers }],
        activePageIndex: 0,
        layers,
        activeLayerIds: [],
        activeTool: "select",
        brushSize: 20,
        brushColor: "#000000",
        brushOpacity: 1,
        historyPast: [],
        historyFuture: [],
        historyIndex: -1,
        userGuides: { h: [], v: [] },
      });
    },
  };
}
