// The pieces drawn by `RecordAreaSelect`: the display buttons, the grips that
// edit the area, its bar with shapes, Cancel and Record, and the dashed
// outline left during the take.

import { type KeyboardEvent, useState } from "react";
import { displayLabel, displayName } from "@/capture/hud/hud-model";
import {
  AREA_RATIOS,
  GRAB_CURSOR,
  HANDLES,
  handlePoint,
  hasRatio,
} from "@/capture/overlay/area-edit";
import type { Point, Size } from "@/capture/overlay/geometry";
import { messageOf } from "@/lib/error-message";
import { cn } from "@/lib/utils";
import {
  type OverlaySession,
  overlayDisplay,
  type Rect,
} from "@/studio/lib/capture-native";

const HANDLE_SIZE = 10;

/** Size of the bar with shapes, Cancel and Record, in CSS px. */
export const AREA_BAR: Size = { width: 444, height: 48 };

/** Enter on a focused button presses it instead of starting the recording. */
const pressWithEnter = (event: KeyboardEvent): void => {
  if (event.key === "Enter") {
    event.stopPropagation();
  }
};

/**
 * One button per display, under the hints: the pick moves to that display.
 * Rust sends it as a new session, which starts the overlay fresh.
 */
export const DisplayButtons = ({ session }: { session: OverlaySession }) => {
  const [error, setError] = useState<string | null>(null);

  const move = async (displayId: string): Promise<void> => {
    setError(null);
    try {
      await overlayDisplay(session.sessionId, displayId);
    } catch (reason) {
      setError(`That display could not be used. ${messageOf(reason)}`);
    }
  };

  return (
    <div className="pointer-events-none absolute inset-x-0 top-[72px] flex flex-col items-center gap-2 px-6">
      <fieldset
        aria-label="Display to record"
        className="pointer-events-auto flex max-w-full cursor-default flex-wrap justify-center gap-1 rounded-3xl bg-popover p-1.5 text-popover-foreground shadow-[0_10px_24px_-10px_rgb(0_0_0/0.7)] ring-1 ring-foreground/10"
        onPointerDown={(event) => event.stopPropagation()}
      >
        {session.displays.map((display, index) => {
          const current = display.id === session.display.id;
          return (
            <button
              aria-pressed={current}
              className={cn(
                "h-9 rounded-full px-3.5 font-medium text-[13px] outline-none transition-colors duration-100 hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring/60",
                current && "bg-foreground/14"
              )}
              key={display.id}
              onClick={() => {
                if (!current) {
                  move(display.id).catch(() => undefined);
                }
              }}
              onKeyDown={pressWithEnter}
              title={displayLabel(display, index)}
              type="button"
            >
              {displayName(display, index)}
            </button>
          );
        })}
      </fieldset>
      {error ? (
        <p
          className="rounded-full bg-black/75 px-4 py-1.5 text-[12px] text-white"
          role="alert"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
};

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

/** The common shapes, Cancel and Record, next to the area. */
export const AreaToolbar = ({
  position,
  rect,
  onRatio,
  onCancel,
  onRecord,
}: {
  position: Point;
  rect: Rect;
  /** Gives the area this shape (width divided by height). */
  onRatio: (ratio: number) => void;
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
    {AREA_RATIOS.map(({ label, value }) => (
      <button
        aria-label={`Shape ${label}`}
        aria-pressed={hasRatio(rect, value)}
        className={cn(
          "h-9 w-[46px] shrink-0 rounded-full font-medium text-[13px] tabular-nums outline-none transition-colors duration-100 hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring/60",
          hasRatio(rect, value) && "bg-foreground/14"
        )}
        key={label}
        onClick={() => onRatio(value)}
        onKeyDown={pressWithEnter}
        type="button"
      >
        {label}
      </button>
    ))}
    <button
      className="flex h-9 flex-1 items-center justify-center rounded-full bg-foreground/8 font-medium text-[13px] outline-none transition-colors duration-100 hover:bg-foreground/14 focus-visible:ring-2 focus-visible:ring-ring/60"
      onClick={onCancel}
      onKeyDown={pressWithEnter}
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
