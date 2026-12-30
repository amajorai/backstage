// biome-ignore-all lint/style/useFilenamingConvention: the timeline components are PascalCase files; renaming this one pulls ZoomTrack.tsx into the change
import { ZoomIn } from "lucide-react";
import type { KeyboardEvent } from "react";
import { select as playSelect } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import {
  msToPx,
  pxToMs,
  TIMELINE_START_PX,
} from "@/studio/components/timeline-geometry";
import { usePointerDrag } from "@/studio/components/use-pointer-drag";
import { outputToSource, type TimeRange } from "@/studio/lib/timeline";
import {
  useVideoEditorStore,
  type ZoomDragMode,
} from "@/studio/stores/video-editor-store";
import type { Clip, ZoomSegment } from "@/studio/types";

/** Keyboard nudge of a zoom segment, in source milliseconds. */
const KEY_STEP_MS = 100;
const KEY_STEP_LARGE_MS = 1000;

interface ZoomItemProps {
  zoom: ZoomSegment;
  /** Where the segment shows on the output timeline (one per clip it touches). */
  ranges: TimeRange[];
  clips: readonly Clip[];
  pxPerSecond: number;
  selected: boolean;
}

interface ZoomDragContext {
  start: number;
  end: number;
  /** Source ms per output ms where the drag began. */
  speed: number;
  pxPerSecond: number;
}

/** One zoom segment on the zoom track: drag to move, edges to resize. */
export const ZoomItem = ({
  zoom,
  ranges,
  clips,
  pxPerSecond,
  selected,
}: ZoomItemProps) => {
  const store = useVideoEditorStore();
  const isAuto = zoom.origin === "auto";
  const name = `${isAuto ? "Automatic zoom" : "Zoom"} ${zoom.scale.toFixed(1)}x`;

  const beginDrag = (outputMs: number): ZoomDragContext => {
    store.getState().select({ kind: "zoom", id: zoom.id });
    return {
      start: zoom.start,
      end: zoom.end,
      speed: outputToSource(clips, outputMs)?.clip.speed ?? 1,
      pxPerSecond,
    };
  };

  const moveBy =
    (mode: ZoomDragMode) => (context: ZoomDragContext, dx: number) => {
      const delta = pxToMs(dx, context.pxPerSecond) * context.speed;
      store
        .getState()
        .setZoomRange(
          zoom.id,
          mode,
          context.start + delta,
          context.end + delta
        );
    };

  const firstRange = ranges[0];
  const lastRange = ranges.at(-1) ?? firstRange;

  const move = usePointerDrag<ZoomDragContext>({
    historyLabel: "Move zoom",
    onStart: () => beginDrag(firstRange?.start ?? 0),
    onMove: moveBy("move"),
  });
  const resizeStart = usePointerDrag<ZoomDragContext>({
    historyLabel: "Resize zoom",
    onStart: () => beginDrag(firstRange?.start ?? 0),
    onMove: moveBy("start"),
  });
  const resizeEnd = usePointerDrag<ZoomDragContext>({
    historyLabel: "Resize zoom",
    onStart: () => beginDrag(lastRange?.end ?? 0),
    onMove: moveBy("end"),
  });

  const onKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    mode: ZoomDragMode
  ) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? KEY_STEP_LARGE_MS : KEY_STEP_MS;
    const delta = event.key === "ArrowLeft" ? -step : step;
    store
      .getState()
      .setZoomRange(zoom.id, mode, zoom.start + delta, zoom.end + delta);
  };

  if (!(firstRange && lastRange)) {
    // Entirely inside a cut: nothing to show on the output timeline.
    return null;
  }

  return (
    <>
      {ranges.map((range, index) => {
        const left = TIMELINE_START_PX + msToPx(range.start, pxPerSecond);
        const width = Math.max(6, msToPx(range.end - range.start, pxPerSecond));
        const isFirst = index === 0;
        const isLast = index === ranges.length - 1;
        return (
          <div
            className="group absolute top-1.5 bottom-1.5"
            // Not by its start: that changes while it is dragged, and a new
            // element in its place would lose the pointer.
            key={`${zoom.id}-${index}`}
            style={{ left, width }}
          >
            <button
              aria-label={`${name}, part ${index + 1} of ${ranges.length}. Drag to move, arrow keys nudge.`}
              aria-pressed={selected}
              className={cn(
                "flex h-full w-full cursor-grab touch-none select-none items-center gap-1 overflow-hidden rounded-md border px-2.5 font-medium text-[11px] tabular-nums transition-colors active:cursor-grabbing",
                isAuto
                  ? "border-amber-500/60 border-dashed bg-amber-500/15 text-amber-900 hover:bg-amber-500/25 dark:text-amber-100"
                  : "border-amber-500 bg-amber-500/35 text-amber-950 hover:bg-amber-500/45 dark:text-amber-50",
                selected &&
                  "ring-2 ring-amber-500 ring-offset-1 ring-offset-background"
              )}
              onClick={() => {
                playSelect();
                store.getState().select({ kind: "zoom", id: zoom.id });
              }}
              onKeyDown={(event) => onKeyDown(event, "move")}
              type="button"
              {...move}
            >
              <ZoomIn aria-hidden="true" className="size-3 shrink-0" />
              <span className="truncate">{zoom.scale.toFixed(1)}x</span>
            </button>
            {isFirst && (
              <button
                aria-label={`Resize start of ${name}`}
                className="absolute top-0 bottom-0 left-0 w-2 cursor-ew-resize touch-none rounded-l-md bg-foreground/40 opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
                onKeyDown={(event) => onKeyDown(event, "start")}
                type="button"
                {...resizeStart}
              />
            )}
            {isLast && (
              <button
                aria-label={`Resize end of ${name}`}
                className="absolute top-0 right-0 bottom-0 w-2 cursor-ew-resize touch-none rounded-r-md bg-foreground/40 opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
                onKeyDown={(event) => onKeyDown(event, "end")}
                type="button"
                {...resizeEnd}
              />
            )}
          </div>
        );
      })}
    </>
  );
};
