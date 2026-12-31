// Changing, copying and deleting the layers of the page.
import { withGroupLocks } from "@/lib/group-locks";
import { planSetAsBackground } from "@/lib/layer-background";
import {
  buildParentMap,
  cloneLayersWithNewIds,
  collectCopyLayers,
  duplicateUnits,
  isDescendantOf,
} from "@/lib/layer-stack";
import { pageLayers, setPageLayers } from "@/stores/editor-store/page-layers";
import type {
  EditorGet,
  EditorSet,
  EditorState,
  Layer,
} from "@/stores/editor-store/types";
import { currentClipboard, setLayerClipboard } from "@/stores/layer-clipboard";

type LayerActions = Pick<
  EditorState,
  | "copyLayers"
  | "duplicateLayer"
  | "duplicateLayers"
  | "pasteLayers"
  | "removeLayer"
  | "removeLayers"
  | "setLayerAsBackground"
  | "updateLayer"
  | "updateLayersMap"
>;

/** Offset of pasted and duplicated copies, so they are visible at once. */
const PASTE_OFFSET = 20;

const newId = () => crypto.randomUUID();

export function createLayerActions(
  set: EditorSet,
  get: EditorGet
): LayerActions {
  return {
    removeLayer: (id) => {
      get().pushHistory("Delete Layer");
      const layers = pageLayers(get);
      // A group goes with all its descendants (nested groups too)
      const parents = buildParentMap(layers);
      const isRemoved = (layerId: string) =>
        layerId === id || isDescendantOf(parents, layerId, id);
      const removedIds = new Set(
        layers.filter((l) => isRemoved(l.id)).map((l) => l.id)
      );
      setPageLayers(
        set,
        get,
        layers.filter((l) => !removedIds.has(l.id)),
        {
          activeLayerIds: get().activeLayerIds.filter(
            (activeId) => !removedIds.has(activeId)
          ),
        }
      );
    },

    removeLayers: (ids) => {
      const layers = pageLayers(get);
      // Don't remove locked layers, nor layers of a locked group
      const chosen = withGroupLocks(layers).filter(
        (l) => ids.includes(l.id) && !l.locked
      );
      if (chosen.length === 0) {
        return;
      }
      // Pushed after the no-op guard so nothing-to-do adds no undo step (B2)
      get().pushHistory("Delete Layers");
      const chosenIds = new Set(chosen.map((l) => l.id));
      // Also remove all descendants of any groups being removed
      const groupIds = chosen
        .filter((l) => l.type === "group")
        .map((l) => l.id);
      const parents = buildParentMap(layers);
      setPageLayers(
        set,
        get,
        layers.filter(
          (l) =>
            !(
              chosenIds.has(l.id) ||
              groupIds.some((g) => isDescendantOf(parents, l.id, g))
            )
        ),
        {
          activeLayerIds: get().activeLayerIds.filter(
            (id) => !chosenIds.has(id)
          ),
        }
      );
    },

    copyLayers: () => {
      const { activeLayerIds, layers } = get();
      // A selected group is copied with its whole span (B7)
      const layersToCopy = collectCopyLayers(layers, activeLayerIds);
      if (layersToCopy.length > 0) {
        const clipped: Layer[] = JSON.parse(JSON.stringify(layersToCopy));
        setLayerClipboard(clipped);
        set({ clipboard: clipped });
      }
    },

    pasteLayers: () => {
      // The shared clipboard: a copy made in another image tab counts too
      const clipboard = currentClipboard();
      if (clipboard.length === 0) {
        return;
      }
      get().pushHistory("Paste");
      // New ids; pasted children point to their pasted header, and a child
      // copied without its group does not claim the original group (B7)
      const { layers, rootIds } = cloneLayersWithNewIds(
        clipboard,
        PASTE_OFFSET,
        newId
      );
      setPageLayers(set, get, [...pageLayers(get), ...layers], {
        activeLayerIds: rootIds,
      });
    },

    duplicateLayer: (id) => get().duplicateLayers([id]),

    duplicateLayers: (ids) => {
      // Canva-style: each copy sits just above its source, offset like paste;
      // a group is copied with its whole span (nested groups too) and a child
      // copy stays in its group (B5, B6)
      const result = duplicateUnits(pageLayers(get), ids, PASTE_OFFSET, newId);
      if (!result || result.newIds.length === 0) {
        return;
      }
      get().pushHistory(
        result.newIds.length > 1 ? "Duplicate Layers" : "Duplicate Layer"
      );
      setPageLayers(set, get, result.layers, {
        activeLayerIds: result.newIds,
      });
    },

    setLayerAsBackground: (id) => {
      const { canvasHeight, canvasWidth, layers } = get();
      // Right above the page's locked Background rect, covering the page (B1)
      const newLayers = planSetAsBackground(layers, id, {
        width: canvasWidth,
        height: canvasHeight,
      });
      if (newLayers) {
        get().pushHistory("Set Background");
        setPageLayers(set, get, newLayers);
      }
    },

    updateLayer: (id, updates) =>
      setPageLayers(
        set,
        get,
        pageLayers(get).map((l) =>
          l.id === id ? ({ ...l, ...updates } as Layer) : l
        )
      ),

    updateLayersMap: (updates) =>
      setPageLayers(
        set,
        get,
        pageLayers(get).map((l) => {
          const changes = updates[l.id];
          return changes ? ({ ...l, ...changes } as Layer) : l;
        })
      ),
  };
}
