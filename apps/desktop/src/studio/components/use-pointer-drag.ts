import type { PointerEvent as ReactPointerEvent } from "react";
import { useEffect, useRef } from "react";
import { useHistoryTransaction } from "@/studio/components/use-history-transaction";

/** Pointer travel (CSS px) below which a press counts as a click. */
const CLICK_SLOP_PX = 3;

/** What a drag tells about the pointer. */
export interface DragPointer {
  clientX: number;
  /** The element that was pressed. */
  currentTarget: HTMLElement;
}

export interface PointerDragOptions<T> {
  /** Return the drag context, or null to ignore this press. */
  onStart: (event: ReactPointerEvent<HTMLElement>) => T | null;
  /** `dx` is the pointer travel since the press, in CSS pixels. */
  onMove: (context: T, dx: number, pointer: DragPointer) => void;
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

/** What React's and the window's pointer events have in common. */
interface PointerPlace {
  clientX: number;
  pointerId: number;
}

interface ActiveDrag<T> {
  context: T;
  element: HTMLElement;
  pointerId: number;
  startX: number;
  moved: boolean;
  /** Stops listening to the window. */
  release: () => void;
}

/**
 * Pointer-captured drag with an optional history transaction around it, so a
 * drag is one undo step and a click is none. Text is not selected while
 * dragging. The drag goes on when the pressed element leaves the page (a part
 * of a zoom does when it is dragged over a cut) or gets another place in it (a
 * title does when it passes another one): the browser then ends the capture,
 * and the window sees the pointer in its place.
 */
export const usePointerDrag = <T>(
  options: PointerDragOptions<T>
): PointerDragHandlers => {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const activeRef = useRef<ActiveDrag<T> | null>(null);
  const transaction = useHistoryTransaction(options.historyLabel ?? "Edit");

  useEffect(() => () => activeRef.current?.release(), []);

  const finish = ({ pointerId }: PointerPlace) => {
    const active = activeRef.current;
    if (!active || active.pointerId !== pointerId) {
      return;
    }
    activeRef.current = null;
    active.release();
    if (active.element.hasPointerCapture(pointerId)) {
      active.element.releasePointerCapture(pointerId);
    }
    optionsRef.current.onEnd?.(active.context, active.moved);
    transaction.finish();
  };

  const moveTo = ({ clientX, pointerId }: PointerPlace) => {
    const active = activeRef.current;
    if (!active || active.pointerId !== pointerId) {
      return;
    }
    const dx = clientX - active.startX;
    if (Math.abs(dx) >= CLICK_SLOP_PX) {
      active.moved = true;
    }
    if (active.moved) {
      optionsRef.current.onMove(active.context, dx, {
        clientX,
        currentTarget: active.element,
      });
    }
  };

  /** Follows the pointer on the window where `element` does not see it. */
  const watchWindow = (element: HTMLElement): (() => void) => {
    const onMove = (event: PointerEvent) => {
      if (!(element.isConnected && event.composedPath().includes(element))) {
        moveTo(event);
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
  };

  /** Takes the pointer back when moving the element in the page lost it. */
  const recapture = ({ pointerId }: PointerPlace) => {
    const active = activeRef.current;
    if (active?.pointerId !== pointerId || !active.element.isConnected) {
      return;
    }
    try {
      active.element.setPointerCapture(pointerId);
    } catch {
      // The pointer is gone, so no release will come.
      finish({ clientX: active.startX, pointerId });
    }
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
        element: event.currentTarget,
        pointerId: event.pointerId,
        startX: event.clientX,
        moved: false,
        release: watchWindow(event.currentTarget),
      };
      if (optionsRef.current.historyLabel) {
        transaction.start();
      }
    },
    onPointerMove: moveTo,
    onPointerUp: finish,
    onPointerCancel: finish,
    onLostPointerCapture: recapture,
  };
};
