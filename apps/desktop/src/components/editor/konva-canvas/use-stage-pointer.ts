// What the mouse and touch do on the canvas, for each tool.
import { toast } from "@yusufceng1z/ding-react";
import { useEffect, useRef } from "react";
import {
  isAdditive,
  isOnOverlay,
  layerIdOf,
} from "@/components/editor/konva-canvas/stage-nodes";
import {
  type Gesture,
  type StageEvent,
  type StageRefs,
  type StageView,
  toCanvasPoint,
  withoutOverlay,
} from "@/components/editor/konva-canvas/stage-view";
import { updateNewLayer } from "@/components/editor/new-layer-placement";
import { withGroupLocks } from "@/lib/group-locks";
import type { Point } from "@/lib/paint-stroke";
import { useEditorStoreApi } from "@/stores/editor-store-context";

type StartGesture = (point: Point) => Gesture | null;

export interface StageTools {
  drag: {
    isUnder: (point: Point) => boolean;
    startUnder: (point: Point, pressedId: string | null) => Gesture | null;
  };
  isEditingText: boolean;
  magic: {
    pick: (point: Point, e: StageEvent) => Promise<void>;
    start: StartGesture;
  };
  paint: { start: StartGesture };
  selectionBox: { start: (point: Point, isAdding: boolean) => Gesture };
}

const isOtherButton = ({ evt }: StageEvent): boolean =>
  "button" in evt && evt.button !== 0;

const isOnStage = ({ target }: StageEvent): boolean =>
  target === target.getStage();

const hexByte = (value: number): string => value.toString(16).padStart(2, "0");

/** The colour of the picture under the mouse. */
function colorUnderMouse(refs: StageRefs): string | null {
  return withoutOverlay(refs, (stage) => {
    const mouse = stage.getPointerPosition();
    const pixel = stage.toCanvas({
      height: 1,
      pixelRatio: 1,
      width: 1,
      x: Math.round(mouse?.x ?? 0),
      y: Math.round(mouse?.y ?? 0),
    });
    const data = pixel.getContext("2d")?.getImageData(0, 0, 1, 1).data;
    return data ? `#${[...data].slice(0, 3).map(hexByte).join("")}` : null;
  });
}

export function useStagePointer(
  view: StageView,
  refs: StageRefs,
  tools: StageTools
) {
  const store = useEditorStoreApi();
  const gestureRef = useRef<Gesture | null>(null);
  /** The press did something already, so its click does nothing. */
  const skipClickRef = useRef(false);

  // A release outside the canvas ends the gesture too
  useEffect(() => {
    const onRelease = (evt: MouseEvent | TouchEvent) => {
      const gesture = gestureRef.current;
      gestureRef.current = null;
      gesture?.end({ evt });
    };
    window.addEventListener("mouseup", onRelease);
    window.addEventListener("touchend", onRelease);
    return () => {
      window.removeEventListener("mouseup", onRelease);
      window.removeEventListener("touchend", onRelease);
    };
  }, []);

  const pointer = (): Point | null => {
    const mouse = refs.stage.current?.getPointerPosition();
    return mouse ? toCanvasPoint(view, mouse) : null;
  };

  const startSelecting = (e: StageEvent, point: Point): Gesture | null => {
    if (tools.isEditingText || isOnOverlay(e)) {
      return null;
    }
    const pressedId = isOnStage(e) ? null : layerIdOf(e);
    if (pressedId && store.getState().activeLayerIds.includes(pressedId)) {
      // Konva drags it
      return null;
    }
    const under = tools.drag.startUnder(point, pressedId);
    if (under || !isOnStage(e)) {
      return under;
    }
    return tools.selectionBox.start(point, isAdditive(e));
  };

  const startGesture = (e: StageEvent, point: Point): Gesture | null => {
    switch (store.getState().activeTool) {
      case "brush":
      case "eraser":
        return tools.paint.start(point);
      case "magic-select":
        return tools.magic.start(point);
      case "select":
        return startSelecting(e, point);
      default:
        return null;
    }
  };

  const onDown = (e: StageEvent) => {
    skipClickRef.current = false;
    const point = pointer();
    if (point && !isOtherButton(e)) {
      gestureRef.current = startGesture(e, point);
    }
  };

  const onMove = () => {
    const point = pointer();
    if (point) {
      gestureRef.current?.move(point);
    }
  };

  const onUp = (e: StageEvent) => {
    const gesture = gestureRef.current;
    gestureRef.current = null;
    if (gesture) {
      skipClickRef.current = gesture.end(e);
    }
  };

  const pickColor = () => {
    const color = colorUnderMouse(refs);
    if (!color) {
      return;
    }
    const state = store.getState();
    state.setBrushColor(color);
    const active = withGroupLocks(state.layers).find((l) =>
      state.activeLayerIds.includes(l.id)
    );
    const isFilled = active?.type === "text" || active?.type === "shape";
    if (isFilled && !active.locked && active.fill !== color) {
      state.pushHistory("Fill Color");
      state.updateLayer(active.id, { fill: color });
    }
    state.setActiveTool("select");
    toast.success(`Sampled: ${color}`, { duration: 2000 });
  };

  const clickEmpty = (point: Point) => {
    const { activeTool, addShapeLayer, addTextLayer, setActiveLayers } =
      store.getState();
    if (activeTool === "text") {
      addTextLayer("Your Text");
      updateNewLayer(store, point);
    } else if (activeTool === "rect" || activeTool === "ellipse") {
      addShapeLayer(activeTool);
      updateNewLayer(store, point);
    } else {
      setActiveLayers([]);
    }
  };

  const clickLayer = (e: StageEvent, point: Point) => {
    const { activeLayerIds, setActiveLayers, toggleLayerSelection } =
      store.getState();
    const id = layerIdOf(e);
    if (!id) {
      setActiveLayers([]);
    } else if (isAdditive(e)) {
      toggleLayerSelection(id);
    } else if (!(activeLayerIds.includes(id) || tools.drag.isUnder(point))) {
      setActiveLayers([id]);
    }
  };

  const onClick = (e: StageEvent) => {
    const point = pointer();
    if (skipClickRef.current || !point || isOtherButton(e)) {
      skipClickRef.current = false;
      return;
    }
    switch (store.getState().activeTool) {
      case "brush":
      case "crop":
      case "eraser":
        return;
      case "eyedropper":
        pickColor();
        return;
      case "magic-select":
        tools.magic.pick(point, e);
        return;
      default:
    }
    if (tools.isEditingText || isOnOverlay(e)) {
      return;
    }
    if (isOnStage(e)) {
      clickEmpty(point);
    } else {
      clickLayer(e, point);
    }
  };

  return {
    onClick,
    onMouseDown: onDown,
    onMouseMove: onMove,
    onMouseUp: onUp,
    onTap: onClick,
    onTouchEnd: onUp,
    onTouchMove: onMove,
    onTouchStart: onDown,
  };
}
