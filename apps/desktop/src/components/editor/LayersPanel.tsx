import { ContextMenu, ContextMenuTrigger } from "@repo/ui/context-menu";
import { Input } from "@repo/ui/input";
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Lock,
  Unlock,
} from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { buildDisplayItems } from "@/components/editor/layers-panel/display-items";
import { LayerRowMenu } from "@/components/editor/layers-panel/layer-row-menu";
import { LayerThumbnail } from "@/components/editor/layers-panel/layer-thumbnail";
import { LayersFooter } from "@/components/editor/layers-panel/layers-footer";
import { useLayerDrag } from "@/components/editor/layers-panel/use-layer-drag";
import { ScrollFadeEffect } from "@/components/scroll-fade-effect";
import { isComposing } from "@/lib/shortcut-match";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { useEditorStore } from "@/stores/editor-store-context";
import type { GroupLayer, Layer } from "@/stores/use-editor-store";

export function LayersPanel() {
  const {
    layers,
    activeLayerIds,
    updateLayer,
    setActiveLayers,
    toggleLayerSelection,
    pasteLayers,
    pushHistory,
    createGroup,
    toggleGroupCollapse,
  } = useEditorStore();

  const [editingLayerId, setEditingLayerId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [pasteMenuPos, setPasteMenuPos] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const {
    draggingRealIdx,
    dropIntoGroupId,
    dropPosition,
    dropRealIdx,
    handlePointerDown,
  } = useLayerDrag(listRef, editingLayerId !== null);

  const displayItems = useMemo(() => buildDisplayItems(layers), [layers]);

  const startEditing = useCallback((layerId: string, currentName: string) => {
    setEditingLayerId(layerId);
    setEditingName(currentName);
    setTimeout(() => inputRef.current?.select(), 0);
  }, []);

  const finishEditing = useCallback(() => {
    const name = editingName.trim();
    const layer = layers.find((l) => l.id === editingLayerId);
    if (layer && name && name !== layer.name) {
      pushHistory("Rename Layer");
      updateLayer(layer.id, { name });
    }
    setEditingLayerId(null);
    setEditingName("");
  }, [editingLayerId, editingName, layers, pushHistory, updateLayer]);

  const cancelEditing = useCallback(() => {
    setEditingLayerId(null);
    setEditingName("");
  }, []);

  function renderLayerRow(
    layer: Layer,
    realIdx: number,
    depth: number,
    isChildRow = false
  ) {
    const isEditing = editingLayerId === layer.id;
    const isSelected = activeLayerIds.includes(layer.id);
    const isDragging = draggingRealIdx === realIdx;
    const isReorderTarget =
      draggingRealIdx !== null &&
      dropRealIdx === realIdx &&
      dropIntoGroupId === null &&
      draggingRealIdx !== realIdx;
    const isGroupDropTarget =
      layer.type === "group" && dropIntoGroupId === layer.id;
    const showLineBefore = isReorderTarget && dropPosition === "before";
    const showLineAfter = isReorderTarget && dropPosition === "after";

    const isGroup = layer.type === "group";
    const group = isGroup ? (layer as GroupLayer) : null;

    const rowContent = (
      <div className="relative" style={{ marginLeft: `${depth}rem` }}>
        {showLineBefore && (
          <div className="absolute -top-0.5 right-0 left-0 z-10 h-0.5 rounded-full bg-primary" />
        )}
        {showLineAfter && (
          <div className="absolute right-0 -bottom-0.5 left-0 z-10 h-0.5 rounded-full bg-primary" />
        )}
        <div
          className={cn(
            "flex cursor-grab items-center gap-1.5 rounded-md px-1.5 py-1 text-xs transition-colors",
            isSelected ? "bg-primary/20 text-primary" : "hover:bg-muted/50",
            isGroupDropTarget ? "bg-accent/10 ring-2 ring-accent" : "",
            isDragging ? "opacity-50" : ""
          )}
          data-group-id={isGroup ? layer.id : null}
          data-is-group={isGroup ? "true" : "false"}
          data-layer-item="true"
          data-real-idx={realIdx}
          onClick={(e) => {
            if (draggingRealIdx !== null) return;
            if (e.metaKey || e.ctrlKey || e.shiftKey) {
              toggleLayerSelection(layer.id);
            } else {
              setActiveLayers([layer.id]);
            }
          }}
          onKeyDown={(e) => e.key === "Enter" && setActiveLayers([layer.id])}
          onPointerDown={(e) => handlePointerDown(e, realIdx)}
          role="button"
          tabIndex={0}
        >
          {/* Collapse toggle for groups */}
          {isGroup ? (
            <button
              className="flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
              onClick={(e) => {
                e.stopPropagation();
                sounds.click();
                toggleGroupCollapse(layer.id);
              }}
              type="button"
            >
              {group?.collapsed ? (
                <ChevronRight className="size-3" />
              ) : (
                <ChevronDown className="size-3" />
              )}
            </button>
          ) : (
            <div className="w-4 shrink-0" />
          )}

          {/* Visibility + Lock */}
          <div className="flex shrink-0">
            <button
              className="flex size-5 items-center justify-center rounded text-muted-foreground hover:text-foreground"
              onClick={(e) => {
                e.stopPropagation();
                sounds.click();
                pushHistory(layer.visible ? "Hide Layer" : "Show Layer");
                updateLayer(layer.id, { visible: !layer.visible });
              }}
              type="button"
            >
              {layer.visible ? (
                <Eye className="size-3" />
              ) : (
                <EyeOff className="size-3" />
              )}
            </button>
            <button
              className={cn(
                "flex size-5 items-center justify-center rounded",
                layer.locked
                  ? "text-destructive"
                  : "text-muted-foreground hover:text-foreground"
              )}
              onClick={(e) => {
                e.stopPropagation();
                sounds.click();
                pushHistory(layer.locked ? "Unlock Layer" : "Lock Layer");
                updateLayer(layer.id, { locked: !layer.locked });
              }}
              type="button"
            >
              {layer.locked ? (
                <Lock className="size-3" />
              ) : (
                <Unlock className="size-3" />
              )}
            </button>
          </div>

          {/* Thumbnail */}
          <LayerThumbnail layer={layer} />

          {/* Name */}
          {isEditing ? (
            <Input
              autoFocus
              className="h-5 flex-1 border-0 bg-transparent px-1 text-xs shadow-none ring-0 focus-visible:ring-0 md:text-xs dark:bg-transparent"
              onBlur={finishEditing}
              onChange={(e) => setEditingName(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (isComposing(e)) {
                  return;
                }
                if (e.key === "Enter") finishEditing();
                if (e.key === "Escape") cancelEditing();
              }}
              ref={inputRef}
              value={editingName}
            />
          ) : (
            <span
              className="flex-1 select-none truncate"
              onDoubleClick={(e) => {
                e.stopPropagation();
                startEditing(layer.id, layer.name);
              }}
            >
              {layer.name}
            </span>
          )}
        </div>
      </div>
    );

    return (
      <ContextMenu key={layer.id}>
        <ContextMenuTrigger>{rowContent}</ContextMenuTrigger>
        <LayerRowMenu isChildRow={isChildRow} layer={layer} />
      </ContextMenu>
    );
  }

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <ScrollFadeEffect
        className="flex-1 p-1.5"
        onClick={(e) => {
          const target = e.target as HTMLElement;
          if (!target.closest("[data-layer-item]")) {
            setActiveLayers([]);
          }
        }}
        onContextMenu={(e) => {
          const target = e.target as HTMLElement;
          if (!target.closest("[data-layer-item]")) {
            e.preventDefault();
            setPasteMenuPos({ x: e.clientX, y: e.clientY });
          }
        }}
        ref={listRef}
      >
        <div className="flex flex-col gap-1">
          {displayItems.map((item) => {
            const { layer, realIdx, isGroupHeader, children } = item;
            const group = isGroupHeader ? (layer as GroupLayer) : null;

            return (
              <div key={layer.id}>
                {renderLayerRow(layer, realIdx, 0, false)}
                {/* Render children if group is expanded */}
                {group && !group.collapsed && children.length > 0 && (
                  <div className="mt-0.5 flex flex-col gap-1">
                    {children.map((child) =>
                      renderLayerRow(
                        child.layer,
                        child.realIdx,
                        child.depth,
                        true
                      )
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </ScrollFadeEffect>

      <LayersFooter />

      {/* Panel-level paste menu for right-clicking empty space */}
      {pasteMenuPos && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setPasteMenuPos(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setPasteMenuPos(null);
            }}
            onKeyDown={() => {}}
          />
          <div
            className="fixed z-50 min-w-36 rounded-lg border border-border bg-popover p-1 shadow-md ring-1 ring-foreground/10"
            style={{ left: pasteMenuPos.x, top: pasteMenuPos.y }}
          >
            <button
              className="flex w-full items-center rounded-md px-1.5 py-1 text-sm hover:bg-accent hover:text-accent-foreground"
              onClick={() => {
                sounds.click();
                pasteLayers();
                setPasteMenuPos(null);
              }}
              type="button"
            >
              Paste
              <span className="ml-auto text-muted-foreground text-xs">⌘V</span>
            </button>
            <button
              className="flex w-full items-center rounded-md px-1.5 py-1 text-sm hover:bg-accent hover:text-accent-foreground"
              onClick={() => {
                sounds.click();
                createGroup(
                  activeLayerIds.length >= 2 ? activeLayerIds : [],
                  "Group"
                );
                setPasteMenuPos(null);
              }}
              type="button"
            >
              New Group
            </button>
          </div>
        </>
      )}
    </div>
  );
}
