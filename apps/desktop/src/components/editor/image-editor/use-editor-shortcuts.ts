// The keys of the image editor. Kept in one table for each kind of key.
import { toast } from "@yusufceng1z/ding-react";
import { useEffect, useRef } from "react";
import { arrowKeysMoveLayers } from "@/components/editor/image-editor/arrow-keys";
import { selectedImage } from "@/components/editor/image-editor/use-ai-edits";
import type { EditorDialog } from "@/components/editor/image-editor/use-editor-dialog";
import { updateNewLayer } from "@/components/editor/new-layer-placement";
import { RELEASE_FEATURES } from "@/lib/release-features";
import { useEditorStoreApi } from "@/stores/editor-store-context";
import type { EditorState, EditorStore } from "@/stores/use-editor-store";
import { isEditorTabFocused } from "@/stores/use-tabs-store";

interface EditorCommands {
  aiGenerate: () => void;
  export: () => void;
  open: (dialog: EditorDialog) => void;
  removeBackground: () => void;
  save: () => void;
  saveLayerAsImage: () => void;
  smartCrop: () => void;
}

/** For a key that the canvas handles: nothing else may come of it. */
const leaveToCanvas = () => undefined;

type KeyTable = Partial<Record<string, () => void>>;

// Arrow-key nudge (P1): 1 px, 10 px with Shift; a burst is one undo step
const NUDGE_DIRECTIONS: Partial<Record<string, [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const NUDGE_LARGE_STEP = 10;

/** Typing in a field, or focus inside an open dialog or menu (B12). */
export function isBusyElsewhere(): boolean {
  const focused = document.activeElement;
  return (
    focused instanceof HTMLInputElement ||
    focused instanceof HTMLTextAreaElement ||
    focused instanceof HTMLSelectElement ||
    (focused instanceof HTMLElement &&
      (focused.isContentEditable ||
        focused.closest(
          '[role="dialog"], [role="alertdialog"], [role="menu"]'
        ) !== null))
  );
}

/** Keys with Ctrl (Cmd on a Mac). */
function ctrlKeys(
  store: EditorStore,
  commands: EditorCommands,
  isShift: boolean
): KeyTable {
  const state = store.getState();
  const always: KeyTable = {
    // One undo step for the whole selection, groups copied whole (B5). With
    // Magic Select, KonvaCanvas clears the selection instead.
    d:
      state.activeTool === "magic-select"
        ? leaveToCanvas
        : () => state.duplicateLayers(state.activeLayerIds),
    e: commands.export,
  };
  return isShift
    ? { ...always, s: commands.saveLayerAsImage, z: state.redo }
    : {
        ...always,
        c: state.copyLayers,
        s: commands.save,
        y: state.redo,
        z: state.undo,
      };
}

/** Bare letters: the tools, and what opens or starts something. */
function letterKeys(store: EditorStore, commands: EditorCommands): KeyTable {
  const state = store.getState();
  const pickTool = (tool: EditorState["activeTool"], message: string) => () => {
    state.setActiveTool(tool);
    toast.info(message);
  };
  /** Adds a layer in the middle of the canvas. */
  const add =
    (message: string, halfHeight: number, addLayer: () => void) => () => {
      addLayer();
      updateNewLayer(store, {
        x: state.canvasWidth / 2 - 100,
        y: state.canvasHeight / 2 - halfHeight,
      });
      pickTool("select", message)();
    };
  const open = (dialog: EditorDialog, message: string) => () => {
    commands.open(dialog);
    toast.info(message);
  };
  const withImage = (action: () => void) => () => {
    if (selectedImage(store)) {
      action();
    } else {
      toast.info("Select an image layer first");
    }
  };
  return {
    a: commands.aiGenerate,
    b: pickTool("brush", "Brush Tool (B)"),
    c: withImage(pickTool("crop", "Crop Tool (C)")),
    e: pickTool("eraser", "Eraser Tool (E)"),
    g: RELEASE_FEATURES.carouselGenerator
      ? open("carousel", "Generate Carousel (G)")
      : undefined,
    i: pickTool("eyedropper", "Eyedropper (I)"),
    k: open("icon", "Icon Picker (K)"),
    l: open("logo", "Logo Picker (L)"),
    o: add("Added Ellipse (O)", 75, () => state.addShapeLayer("ellipse")),
    p: withImage(() => commands.open("color-background")),
    q: withImage(commands.smartCrop),
    r: add("Added Rectangle (R)", 75, () => state.addShapeLayer("rect")),
    t: add("Added Text (T)", 24, () => state.addTextLayer("Your Text")),
    v: pickTool("select", "Select Tool (V)"),
    w: withImage(pickTool("magic-select", "Magic Select (W)")),
    x: withImage(commands.removeBackground),
    z: withImage(() => commands.open("quick-ai-edit")),
  };
}

/** Arrow keys and Delete, for the selected layers. */
function layerKey(
  store: EditorStore,
  e: KeyboardEvent
): (() => void) | undefined {
  const state = store.getState();
  const { activeLayerIds, activeTool, nudgeLayers, removeLayers } = state;
  const direction = NUDGE_DIRECTIONS[e.key];
  if (direction && arrowKeysMoveLayers(state)) {
    const step = e.shiftKey ? NUDGE_LARGE_STEP : 1;
    return () =>
      nudgeLayers(activeLayerIds, direction[0] * step, direction[1] * step);
  }
  // KonvaCanvas handles Delete while magic select is active
  const isDelete = e.key === "Backspace" || e.key === "Delete";
  if (isDelete && activeTool !== "magic-select") {
    return () => {
      if (activeLayerIds.length > 0) {
        removeLayers(activeLayerIds);
      }
    };
  }
}

function actionFor(
  store: EditorStore,
  commands: EditorCommands,
  e: KeyboardEvent
): (() => void) | undefined {
  // With Shift or Caps Lock the letter comes as a capital
  const key = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    return ctrlKeys(store, commands, e.shiftKey)[key];
  }
  // Bare letters only: Shift+R / Shift+G belong to the rulers / grid toggles
  // in KonvaCanvas (B23)
  const letter =
    e.shiftKey || e.altKey ? undefined : letterKeys(store, commands)[key];
  return letter ?? layerKey(store, e);
}

export function useEditorShortcuts(
  tabId: string,
  commands: EditorCommands
): void {
  const editorStore = useEditorStoreApi();
  const commandsRef = useRef(commands);
  commandsRef.current = commands;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // The editor stays mounted (hidden) behind page tabs: no shortcuts then (B11)
      if (!isEditorTabFocused(tabId) || isBusyElsewhere()) {
        return;
      }
      const action = actionFor(editorStore, commandsRef.current, e);
      if (action) {
        e.preventDefault();
        action();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editorStore, tabId]);
}
