import { type MutableRefObject, useEffect, useState } from "react";
import {
  type StageRefs,
  type StageView,
  toCanvasPoint,
  UI_COLOR,
  workspacePoint,
} from "@/components/editor/konva-canvas/stage-view";
import { SNAP_THRESHOLD, snapPosition, snapTargets } from "@/lib/canvas-snap";
import { useEditorStoreApi } from "@/stores/editor-store-context";

type GuideType = "h" | "v";

/** Called with the kind of guide when a drag out of a ruler starts. */
export type StartGuideRef = MutableRefObject<
  ((type: GuideType) => void) | null
>;

/** The guide that is dragged out of a ruler, until it is let go. */
export function NewGuide({
  refs,
  startRef,
  view,
}: {
  refs: StageRefs;
  startRef: StartGuideRef | undefined;
  view: StageView;
}) {
  const store = useEditorStoreApi();
  const [type, setType] = useState<GuideType | null>(null);
  /** Where it is in the workspace; null outside. */
  const [shownAt, setShownAt] = useState<number | null>(null);

  useEffect(() => {
    if (startRef) {
      startRef.current = setType;
    }
  }, [startRef]);

  useEffect(() => {
    if (!type) {
      return;
    }
    const isAcross = type === "h";
    const size = isAcross ? view.height : view.width;
    const offset = isAcross ? view.offsetY : view.offsetX;
    const end = isAcross ? view.workspaceHeight : view.workspaceWidth;

    /** The place on the canvas, or null when the mouse left the workspace. */
    const positionAt = (e: MouseEvent): number | null => {
      const mouse = workspacePoint(refs, e, view.cssZoom);
      const along = mouse && (isAcross ? mouse.y : mouse.x);
      if (mouse === null || along === null || along < 0 || along > end) {
        return null;
      }
      const point = toCanvasPoint(view, mouse);
      const { activeLayerIds, layers, userGuides } = store.getState();
      const scene = { activeLayerIds, layers, size: view, userGuides };
      return snapPosition(
        isAcross ? point.y : point.x,
        snapTargets(scene)[type],
        SNAP_THRESHOLD * view.screenInv
      );
    };
    const onMove = (e: MouseEvent) => {
      const position = positionAt(e);
      setShownAt(position === null ? null : position * view.scale + offset);
    };
    const onRelease = (e: MouseEvent) => {
      const position = positionAt(e);
      if (position !== null && position >= -size && position <= size * 2) {
        store.getState().addGuide(type, position);
      }
      setType(null);
      setShownAt(null);
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onRelease);
    return () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onRelease);
    };
  }, [refs, store, type, view]);

  if (!type || shownAt === null) {
    return null;
  }
  return (
    <div
      className="pointer-events-none absolute z-[5] opacity-85"
      style={{
        background: UI_COLOR,
        ...(type === "h"
          ? { height: 1, left: 0, top: shownAt, width: "100%" }
          : { height: "100%", left: shownAt, top: 0, width: 1 }),
      }}
    />
  );
}
