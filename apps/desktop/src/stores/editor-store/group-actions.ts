// Making groups, and moving layers in and out of them.
import { planGroup, planRemoveFromGroup } from "@/lib/layer-group-move";
import {
  NEW_LAYER,
  pageLayers,
  setPageLayers,
} from "@/stores/editor-store/page-layers";
import type {
  EditorGet,
  EditorSet,
  EditorState,
  GroupLayer,
  Layer,
} from "@/stores/editor-store/types";
import { insertIntoGroup } from "@/stores/editor-store-helpers";

type GroupActions = Pick<
  EditorState,
  "createGroup" | "moveLayerToGroup" | "toggleGroupCollapse" | "ungroup"
>;

/** The layer in another group, or in none. */
function withParent(layer: Layer, parentId: string | undefined): Layer {
  const { groupId: _, ...rest } = layer;
  return (parentId ? { ...rest, groupId: parentId } : rest) as Layer;
}

export function createGroupActions(
  set: EditorSet,
  get: EditorGet
): GroupActions {
  return {
    createGroup: (layerIds, name = "Group") => {
      const group: GroupLayer = {
        ...NEW_LAYER,
        id: crypto.randomUUID(),
        type: "group",
        name,
        collapsed: false,
      };
      const grouped = planGroup(pageLayers(get), layerIds, group);
      if (grouped) {
        get().pushHistory("Group Layers");
        setPageLayers(set, get, grouped, { activeLayerIds: [group.id] });
      }
    },

    ungroup: (groupId) => {
      get().pushHistory("Ungroup");
      const layers = pageLayers(get);
      // Children of a nested group move up to the group's own parent
      const parentId = layers.find((l) => l.id === groupId)?.groupId;
      setPageLayers(
        set,
        get,
        layers
          .filter((l) => l.id !== groupId)
          .map((l) => (l.groupId === groupId ? withParent(l, parentId) : l)),
        { activeLayerIds: [] }
      );
    },

    toggleGroupCollapse: (groupId) =>
      setPageLayers(
        set,
        get,
        pageLayers(get).map((l) =>
          l.id === groupId && l.type === "group"
            ? { ...l, collapsed: !l.collapsed }
            : l
        )
      ),

    moveLayerToGroup: (layerId, targetGroupId) => {
      const layers = pageLayers(get);
      if (!targetGroupId) {
        // Right above the group it leaves, not on top of the page (B47)
        const left = planRemoveFromGroup(layers, layerId);
        if (left) {
          get().pushHistory("Remove from Group");
          setPageLayers(set, get, left);
        }
        return;
      }
      const moved = layers.find((l) => l.id === layerId);
      if (!moved) {
        return;
      }
      get().pushHistory("Move to Group");
      const newLayers = layers.filter((l) => l !== moved);
      insertIntoGroup(
        newLayers,
        withParent(moved, targetGroupId),
        targetGroupId
      );
      setPageLayers(set, get, newLayers);
    },
  };
}
