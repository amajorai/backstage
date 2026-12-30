import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ARRANGE_MENU_ACTIONS } from "@/components/editor/layer-menu-actions";
import { fittedLayer } from "@/lib/fit-layer";
import type { Point } from "@/lib/paint-stroke";
import { measureTextLayer } from "@/lib/text-measure";
import {
  useEditorStore,
  useEditorStoreApi,
} from "@/stores/editor-store-context";
import type { EditorState, Layer } from "@/stores/use-editor-store";

/** Where the canvas was right-clicked. */
export interface MenuPlace {
  /** On the canvas; a paste goes here. */
  at: Point;
  layerId: string | null;
  /** In the workspace. */
  x: number;
  y: number;
}

interface MenuItem {
  isDanger?: boolean;
  label: string;
  run: (state: EditorState) => void;
}

const NO_TRANSFORM = { rotation: 0, scaleX: 1, scaleY: 1, x: 0, y: 0 };

function resize(state: EditorState, layer: Layer, how: "fit" | "stretch") {
  const canvas = { height: state.canvasHeight, width: state.canvasWidth };
  const updates = fittedLayer(layer, canvas, how, measureTextLayer);
  if (updates) {
    state.pushHistory(how === "fit" ? "Fit to Canvas" : "Stretch to Canvas");
    state.updateLayer(layer.id, updates);
  }
}

/** What can be done with a layer, in groups with a line between them. */
function layerItems(
  layer: Layer,
  paste: MenuItem,
  onRemoveBackground: () => void
): MenuItem[][] {
  const { id } = layer;
  const imageItems: MenuItem[] = [
    { label: "Set as Background", run: (s) => s.setLayerAsBackground(id) },
    {
      label: "Remove Background",
      run: (s) => {
        s.setActiveLayers([id]);
        onRemoveBackground();
      },
    },
  ];
  const groups: MenuItem[][] = [
    [
      { label: "Copy", run: (s) => s.copyLayers() },
      { label: "Duplicate", run: (s) => s.duplicateLayer(id) },
    ],
    ARRANGE_MENU_ACTIONS.map(({ label, run }) => ({
      label,
      run: (s) => run(s, id),
    })),
    layer.type === "image" ? imageItems : [],
    [
      {
        label: "Reset Transform",
        run: (s) => {
          s.pushHistory("Reset Transform");
          s.updateLayer(id, NO_TRANSFORM);
        },
      },
      {
        label: "Center on Canvas",
        run: (s) => s.alignLayers([id], ["center", "middle"]),
      },
      { label: "Fit to Canvas", run: (s) => resize(s, layer, "fit") },
      { label: "Stretch to Canvas", run: (s) => resize(s, layer, "stretch") },
    ],
    [
      {
        label: layer.locked ? "Unlock Layer" : "Lock Layer",
        run: (s) => {
          s.pushHistory(layer.locked ? "Unlock Layer" : "Lock Layer");
          s.updateLayer(id, { locked: !layer.locked });
        },
      },
    ],
    [paste, { isDanger: true, label: "Delete", run: (s) => s.removeLayer(id) }],
  ];
  return groups.filter((group) => group.length > 0);
}

export function CanvasContextMenu({
  onClose,
  onPaste,
  onRemoveBackground,
  place,
}: {
  onClose: () => void;
  onPaste: (at: Point) => void;
  onRemoveBackground: () => void;
  place: MenuPlace;
}) {
  const store = useEditorStoreApi();
  const layer = useEditorStore((s) =>
    s.layers.find((l) => l.id === place.layerId)
  );

  // Kept inside the workspace, which cuts off what sticks out
  const box = useRef<HTMLDivElement>(null);
  const [corner, setCorner] = useState({ left: place.x, top: place.y });
  useLayoutEffect(() => {
    const menu = box.current;
    const room = menu?.offsetParent;
    if (menu && room) {
      const left = Math.min(place.x, room.clientWidth - menu.offsetWidth);
      const top = Math.min(place.y, room.clientHeight - menu.offsetHeight);
      setCorner({ left: Math.max(0, left), top: Math.max(0, top) });
    }
  }, [place]);

  // Any click ends it, also one on an item
  useEffect(() => {
    window.addEventListener("click", onClose);
    return () => window.removeEventListener("click", onClose);
  }, [onClose]);

  const paste: MenuItem = { label: "Paste", run: () => onPaste(place.at) };
  const groups: MenuItem[][] = layer
    ? layerItems(layer, paste, onRemoveBackground)
    : [[paste]];
  return (
    <div
      className="absolute z-50 min-w-[200px] overflow-hidden rounded-lg border border-neutral-600 bg-neutral-800 py-1 shadow-xl"
      ref={box}
      role="menu"
      style={corner}
    >
      {groups.map((group, i) => (
        <Fragment key={group[0]?.label}>
          {i > 0 && <hr className="my-1 border-neutral-700 border-t" />}
          {group.map(({ isDanger, label, run }) => (
            <button
              className={`flex w-full items-center px-4 py-2 text-left text-sm ${
                isDanger
                  ? "text-red-400 hover:bg-red-900/30"
                  : "text-neutral-100 hover:bg-neutral-700"
              }`}
              key={label}
              onClick={() => run(store.getState())}
              role="menuitem"
              type="button"
            >
              {label}
            </button>
          ))}
        </Fragment>
      ))}
    </div>
  );
}
