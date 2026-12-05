// The pieces drawn by `RecordAreaSelect`: the grips that edit the area, its
// Cancel and Record bar, and the dashed outline left during the take.

import { GRAB_CURSOR, HANDLES, handlePoint } from "@/capture/overlay/area-edit";
import type { Point, Size } from "@/capture/overlay/geometry";
import { cn } from "@/lib/utils";
import type { Rect } from "@/studio/lib/capture-native";

const HANDLE_SIZE = 10;

/** Size of the Cancel and Record bar, in CSS px. */
export const AREA_BAR: Size = { width: 236, height: 48 };

/** Dashed outline colour of the running take, by recorder phase. */
const OUTLINE_TONE: Record<string, string> = {
  countdown: "border-amber-400",
  paused: "border-amber-400",
  recording: "border-red-500",
};

/**
 * The move surface over the area and, while it is not being dragged, its
 * eight resize handles. Their `data-grab` tells the press what it edits.
 */
export const AreaGrips = ({
  rect,
  editing,
}: {
  rect: Rect;
  /** False during a drag: the handles hide until the pointer is released. */
  editing: boolean;
}) => (
  <>
    <div
      className="absolute cursor-move"
      data-grab="move"
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
      }}
    />
    {editing
      ? HANDLES.map((handle) => {
          const point = handlePoint(rect, handle);
          return (
            <div
              className="absolute rounded-[3px] border border-black/40 bg-white shadow"
              data-grab={handle}
              key={handle}
              style={{
                left: point.x - HANDLE_SIZE / 2,
                top: point.y - HANDLE_SIZE / 2,
                width: HANDLE_SIZE,
                height: HANDLE_SIZE,
                cursor: GRAB_CURSOR[handle],
              }}
            />
          );
        })
      : null}
  </>
);

/** Cancel and Record, next to the area. */
export const AreaToolbar = ({
  position,
  onCancel,
  onRecord,
}: {
  position: Point;
  onCancel: () => void;
  onRecord: () => void;
}) => (
  <div
    className="fade-in zoom-in-95 absolute flex animate-in items-center gap-1.5 rounded-full bg-popover p-1.5 text-popover-foreground shadow-[0_10px_24px_-10px_rgb(0_0_0/0.7)] ring-1 ring-foreground/10 duration-100"
    onPointerDown={(event) => event.stopPropagation()}
    style={{
      left: position.x,
      top: position.y,
      width: AREA_BAR.width,
      height: AREA_BAR.height,
    }}
  >
    <button
      className="flex h-9 flex-1 items-center justify-center rounded-full bg-foreground/8 font-medium text-[13px] outline-none transition-colors duration-100 hover:bg-foreground/14 focus-visible:ring-2 focus-visible:ring-ring/60"
      onClick={onCancel}
      title="Cancel (Esc)"
      type="button"
    >
      Cancel
    </button>
    <button
      className="flex h-9 flex-1 items-center justify-center gap-2 rounded-full bg-red-600 font-semibold text-[13px] text-white outline-none transition-colors duration-100 hover:bg-red-700 focus-visible:ring-2 focus-visible:ring-red-300"
      onClick={onRecord}
      title="Record this area (Enter)"
      type="button"
    >
      <span aria-hidden="true" className="size-2.5 rounded-full bg-white" />
      Record
    </button>
  </div>
);

/** The dashed outline around the area while it is being recorded. */
export const TakeOutline = ({
  outline,
  phase,
}: {
  outline: Rect;
  /** Recorder phase from the toolbar; undefined before its first state. */
  phase: string | undefined;
}) => (
  <div
    aria-hidden="true"
    className={cn(
      "pointer-events-none fixed rounded-[2px] border-2 border-dashed",
      OUTLINE_TONE[phase ?? ""] ?? "border-primary"
    )}
    style={{
      left: outline.x - 3,
      top: outline.y - 3,
      width: outline.width + 6,
      height: outline.height + 6,
    }}
  />
);
