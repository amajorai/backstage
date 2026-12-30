// The right-click menu of a row.
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from "@repo/ui/context-menu";
import { click as playClick, delete_ as playDelete } from "@/lib/sounds";
import { useEditorStore } from "@/stores/editor-store-context";
import type { Layer } from "@/stores/use-editor-store";

export function LayerRowMenu({
  isChildRow,
  layer,
}: {
  isChildRow: boolean;
  layer: Layer;
}) {
  const {
    activeLayerIds,
    copyLayers,
    createGroup,
    duplicateLayer,
    layers,
    moveLayerToGroup,
    pasteLayers,
    removeLayer,
    setActiveLayers,
    ungroup,
  } = useEditorStore();
  return (
    <ContextMenuContent className="w-48">
      {layer.type === "group" ? (
        <>
          <ContextMenuItem
            onClick={() => {
              playClick();
              setActiveLayers([layer.id]);
              duplicateLayer(layer.id);
            }}
          >
            Duplicate Group
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem
            onClick={() => {
              playClick();
              ungroup(layer.id);
            }}
          >
            Ungroup
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem
            onClick={() => {
              playDelete();
              removeLayer(layer.id);
            }}
            variant="destructive"
          >
            Delete Group &amp; Contents
          </ContextMenuItem>
        </>
      ) : (
        <>
          <ContextMenuItem
            onClick={() => {
              playClick();
              setActiveLayers([layer.id]);
              duplicateLayer(layer.id);
            }}
          >
            Duplicate
          </ContextMenuItem>
          <ContextMenuItem
            onClick={() => {
              playClick();
              setActiveLayers([layer.id]);
              copyLayers();
            }}
          >
            Copy
          </ContextMenuItem>
          <ContextMenuItem
            onClick={() => {
              playClick();
              pasteLayers();
            }}
          >
            Paste
          </ContextMenuItem>
          <ContextMenuSeparator />
          {activeLayerIds.length >= 2 && (
            <ContextMenuItem
              onClick={() => {
                playClick();
                createGroup(activeLayerIds, "Group");
              }}
            >
              Group Selection ({activeLayerIds.length} layers)
            </ContextMenuItem>
          )}
          <ContextMenuItem
            onClick={() => {
              playClick();
              createGroup([layer.id], "Group");
            }}
          >
            New Group from Layer
          </ContextMenuItem>
          {isChildRow && layer.groupId && (
            <ContextMenuItem
              onClick={() => {
                playClick();
                moveLayerToGroup(layer.id, null);
              }}
            >
              Remove from Group
            </ContextMenuItem>
          )}
          <ContextMenuSeparator />
          <ContextMenuItem
            disabled={layers.length <= 1}
            onClick={() => {
              playDelete();
              removeLayer(layer.id);
            }}
            variant="destructive"
          >
            Delete
          </ContextMenuItem>
        </>
      )}
    </ContextMenuContent>
  );
}
