import type { PointerEvent as ReactPointerEvent } from "react";
import { useRef } from "react";
import { useHistoryTransaction } from "@/studio/components/use-history-transaction";

/** Pointer travel (CSS px) below which a press counts as a click. */
const CLICK_SLOP_PX = 3;

export interface PointerDragOptions<T> {
  /** Return the drag context, or null to ignore this press. */
  onStart: (event: ReactPointerEvent<HTMLElement>) => T | null;
  /** `dx` is the pointer travel since the press, in CSS pixels. */
  onMove: (
    context: T,
    dx: number,
    event: ReactPointerEvent<HTMLElement>
  ) => void;
  /** `moved` is false for a plain click. */
  onEnd?: (context: T, moved: boolean) => void;
  /** When set, the whole drag is ONE undo entry with this name. */
  historyLabel?: string;
}

export interface PointerDragHandlers {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
  onLostPointerCapture: (event: ReactPointerEvent<HTMLElement>) => void;
}

interface ActiveDrag<T> {
  context: T;
  pointerId: number;
  startX: number;
  moved: boolean;
}

/**
 * Pointer-captured drag with an optional history transaction around it, so a
 * drag is one undo step and a click is none. Text is not selected while
 * dragging.
 */
export const usePointerDrag = <T>(
  options: PointerDragOptions<T>
): PointerDragHandlers => {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const activeRef = useRef<ActiveDrag<T> | null>(null);
  const transaction = useHistoryTransaction(options.historyLabel ?? "Edit");

  const finish = (event: ReactPointerEvent<HTMLElement>) => {
    const active = activeRef.current;
    if (!active || active.pointerId !== event.pointerId) {
      return;
    }
    activeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    optionsRef.current.onEnd?.(active.context, active.moved);
    transaction.finish();
  };

  return {
    onPointerDown: (event) => {
      if (event.button !== 0 || activeRef.current) {
        return;
      }
      const context = optionsRef.current.onStart(event);
      if (context === null) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      activeRef.current = {
        context,
        pointerId: event.pointerId,
        startX: event.clientX,
        moved: false,
      };
      if (optionsRef.current.historyLabel) {
        transaction.start();
      }
    },
    onPointerMove: (event) => {
      const active = activeRef.current;
      if (!active || active.pointerId !== event.pointerId) {
        return;
      }
      const dx = event.clientX - active.startX;
      if (Math.abs(dx) >= CLICK_SLOP_PX) {
        active.moved = true;
      }
      if (active.moved) {
        optionsRef.current.onMove(active.context, dx, event);
      }
    },
    onPointerUp: finish,
    onPointerCancel: finish,
    onLostPointerCapture: finish,
  };
};
