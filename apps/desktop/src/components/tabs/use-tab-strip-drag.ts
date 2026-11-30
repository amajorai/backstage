// Dragging tabs with the pointer. One gesture covers three things:
// - along the strip, a tab (or a whole split) changes place and the others
//   slide out of its way;
// - inside a split's bracket, a tab changes pane; pulled past the bracket's
//   end it leaves the split, like a tab leaving a tab group in a browser;
// - pulled down onto the workspace, it can be dropped on the edge of a pane
//   to show beside it, or on the middle of a pane to swap with it.

import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { sileo } from "sileo";
import {
  dropIndex,
  moveKey,
  type StripUnit,
  splitKey,
  unitShifts,
} from "@/components/tabs/tab-strip-model";
import {
  dropOnPane,
  paneDropTargetAt,
  useTabDragStore,
  workspaceElement,
} from "@/components/workspace/tab-drag";
import { leafOrder } from "@/lib/split-tree";
import { findSplit } from "@/stores/tab-splits";
import { useTabsStore } from "@/stores/use-tabs-store";

/** Pointer travel before a press becomes a drag. */
const DRAG_START_PX = 6;
/** How far past its bracket a tab is pulled before it leaves the split. */
const TEAR_OUT_PX = 30;
/** How far below the bar the pointer goes before the tab is "lifted". */
const LIFT_PX = 14;

export const ONE_IMAGE_MESSAGE = "A split can show one image at a time for now";

export interface StripDrag {
  /** The dragged unit: a tab id, or a split's key. */
  key: string;
  /** How far the dragged unit has moved along the strip. */
  dx: number;
  /** How far the other units slide to make room. */
  shifts: Map<string, number>;
  /** True while the tab is over the workspace instead of the strip. */
  lifted: boolean;
}

interface Session {
  tabId: string;
  startX: number;
  startY: number;
  started: boolean;
  /** Set when the tab is in a split: it then moves inside the bracket. */
  splitId: string | null;
  key: string;
  units: StripUnit[];
  gap: number;
  /** Pointer distance from the dragged unit's left edge. */
  grabOffset: number;
  newIndex: number;
  lifted: boolean;
}

const measureUnits = (
  strip: HTMLElement,
  tabId: string
): Pick<Session, "splitId" | "key" | "units" | "gap"> | null => {
  const { splits } = useTabsStore.getState();
  const split = findSplit(splits, tabId);
  const container = split
    ? strip.querySelector<HTMLElement>(`[data-strip-split="${split.id}"]`)
    : strip;
  if (!container) {
    return null;
  }
  const elements = container.querySelectorAll<HTMLElement>(
    split ? "[data-strip-tab]" : "[data-strip-segment]"
  );
  const units: StripUnit[] = [];
  for (const element of elements) {
    const key = split ? element.dataset.stripTab : element.dataset.stripSegment;
    if (!key) {
      continue;
    }
    const box = element.getBoundingClientRect();
    units.push({ key, left: box.left, width: box.width });
  }
  const gap = Number.parseFloat(getComputedStyle(container).columnGap) || 0;
  return { splitId: split?.id ?? null, key: tabId, units, gap };
};

export interface TabStripDrag {
  drag: StripDrag | null;
  /** True for the frame in which positions must jump instead of slide. */
  snap: boolean;
  onTabPointerDown: (tabId: string, event: ReactPointerEvent) => void;
  /** True once after a drag, so the click that ends it does not activate. */
  consumeClick: () => boolean;
}

export const useTabStripDrag = (
  stripRef: RefObject<HTMLElement | null>,
  barRef: RefObject<HTMLElement | null>
): TabStripDrag => {
  const [drag, setDrag] = useState<StripDrag | null>(null);
  const [snap, setSnap] = useState(false);
  const session = useRef<Session | null>(null);
  const suppressClick = useRef(false);
  const listeners = useRef<(() => void) | null>(null);

  const releaseSnap = useCallback(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => setSnap(false)));
  }, []);

  const finish = useCallback(() => {
    listeners.current?.();
    listeners.current = null;
    session.current = null;
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
    useTabDragStore.getState().end();
  }, []);

  useEffect(() => finish, [finish]);

  const start = (current: Session, x: number, y: number): boolean => {
    const strip = stripRef.current;
    const measured = strip ? measureUnits(strip, current.tabId) : null;
    const dragged = measured?.units.find((unit) => unit.key === measured.key);
    if (!(measured && dragged)) {
      return false;
    }
    Object.assign(current, measured);
    current.grabOffset = current.startX - dragged.left;
    current.newIndex = measured.units.indexOf(dragged);
    current.started = true;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "grabbing";
    useTabDragStore.getState().begin(current.tabId, x, y);
    return true;
  };

  // The tab was pulled past its bracket: it leaves the split and goes on as
  // a loose tab under the pointer.
  const tearOut = (current: Session, side: "before" | "after"): void => {
    const strip = stripRef.current;
    const store = useTabsStore.getState();
    const split = findSplit(store.splits, current.tabId);
    if (!(strip && split)) {
      return;
    }
    const mates = leafOrder(split.root).filter((id) => id !== current.tabId);
    flushSync(() => {
      setSnap(true);
      setDrag(null);
      store.removeFromSplit(current.tabId);
      const { tabs } = useTabsStore.getState();
      if (side === "before") {
        useTabsStore.getState().moveInStrip(current.tabId, mates[0] ?? null);
      } else {
        const lastAt = tabs.findIndex((tab) => tab.id === mates.at(-1));
        const next = tabs
          .slice(lastAt + 1)
          .find((tab) => tab.id !== current.tabId);
        useTabsStore.getState().moveInStrip(current.tabId, next?.id ?? null);
      }
    });
    const measured = measureUnits(strip, current.tabId);
    if (measured) {
      Object.assign(current, measured);
      current.newIndex = measured.units.findIndex(
        (unit) => unit.key === measured.key
      );
    }
    // Whatever was measured, the tab is loose now: never tear out twice.
    current.splitId = null;
    releaseSnap();
  };

  const track = (current: Session, x: number, y: number): void => {
    const barBottom = barRef.current?.getBoundingClientRect().bottom ?? 0;
    const workspace = workspaceElement.current?.getBoundingClientRect();
    const lifted =
      y > barBottom + LIFT_PX &&
      Boolean(workspace) &&
      x >= (workspace?.left ?? 0) &&
      x <= (workspace?.right ?? 0) &&
      y <= (workspace?.bottom ?? 0);
    current.lifted = lifted;
    useTabDragStore.getState().move(x, y, lifted);
    if (lifted) {
      setDrag({ key: current.key, dx: 0, shifts: new Map(), lifted: true });
      return;
    }
    const dragged = current.units.find((unit) => unit.key === current.key);
    const first = current.units[0];
    const last = current.units.at(-1);
    if (!(dragged && first && last)) {
      return;
    }
    const minLeft = first.left;
    const maxLeft = last.left + last.width - dragged.width;
    const wanted = x - current.grabOffset;
    if (current.splitId && wanted < minLeft - TEAR_OUT_PX) {
      tearOut(current, "before");
      track(current, x, y);
      return;
    }
    if (current.splitId && wanted > maxLeft + TEAR_OUT_PX) {
      tearOut(current, "after");
      track(current, x, y);
      return;
    }
    const left = Math.max(minLeft, Math.min(maxLeft, wanted));
    const newIndex = dropIndex(
      current.units,
      current.key,
      left + dragged.width / 2
    );
    current.newIndex = newIndex;
    setDrag({
      key: current.key,
      dx: left - dragged.left,
      shifts: unitShifts(current.units, current.key, newIndex, current.gap),
      lifted: false,
    });
  };

  // The strip takes its new order; the dragged tab glides from where the
  // pointer left it into its place.
  const settle = (current: Session, change: () => void): void => {
    const selector = `[data-strip-tab="${current.tabId}"]`;
    const before = stripRef.current
      ?.querySelector<HTMLElement>(selector)
      ?.getBoundingClientRect().left;
    flushSync(() => {
      setSnap(true);
      setDrag(null);
      change();
    });
    const element = stripRef.current?.querySelector<HTMLElement>(selector);
    const after = element?.getBoundingClientRect().left;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (
      element &&
      before !== undefined &&
      after !== undefined &&
      Math.abs(before - after) > 1 &&
      !reduced
    ) {
      element.animate(
        [
          { transform: `translateX(${before - after}px)` },
          { transform: "translateX(0)" },
        ],
        { duration: 180, easing: "cubic-bezier(0.23, 1, 0.32, 1)" }
      );
    }
    releaseSnap();
  };

  const drop = (current: Session, x: number, y: number): void => {
    const store = useTabsStore.getState();
    if (current.lifted) {
      const target = paneDropTargetAt(current.tabId, x, y);
      flushSync(() => setDrag(null));
      if (target && !target.allowed) {
        sileo.error({ title: ONE_IMAGE_MESSAGE });
      } else if (target) {
        dropOnPane(current.tabId, target);
      }
      return;
    }
    const keys = current.units.map((unit) => unit.key);
    const order = moveKey(keys, current.key, current.newIndex);
    if (order.every((key, index) => key === keys[index])) {
      settle(current, () => undefined);
      return;
    }
    if (current.splitId) {
      const splitId = current.splitId;
      settle(current, () => store.reorderSplitTabs(splitId, order));
      return;
    }
    const nextKey = order[order.indexOf(current.key) + 1];
    let beforeTabId: string | null = nextKey ?? null;
    if (nextKey?.startsWith("split:")) {
      const split = store.splits.find((s) => splitKey(s.id) === nextKey);
      beforeTabId = split ? (leafOrder(split.root)[0] ?? null) : null;
    }
    settle(current, () => store.moveInStrip(current.tabId, beforeTabId));
  };

  const onTabPointerDown = (tabId: string, event: ReactPointerEvent): void => {
    if (event.button !== 0 || session.current) {
      return;
    }
    const current: Session = {
      tabId,
      startX: event.clientX,
      startY: event.clientY,
      started: false,
      splitId: null,
      key: tabId,
      units: [],
      gap: 0,
      grabOffset: 0,
      newIndex: 0,
      lifted: false,
    };
    session.current = current;

    const onMove = (move: PointerEvent): void => {
      if (!current.started) {
        const far =
          Math.hypot(
            move.clientX - current.startX,
            move.clientY - current.startY
          ) >= DRAG_START_PX;
        if (!(far && start(current, move.clientX, move.clientY))) {
          return;
        }
      }
      track(current, move.clientX, move.clientY);
    };
    const onUp = (up: PointerEvent): void => {
      if (current.started) {
        suppressClick.current = true;
        setTimeout(() => {
          suppressClick.current = false;
        }, 0);
        drop(current, up.clientX, up.clientY);
      }
      finish();
    };
    const onCancel = (): void => {
      if (current.started) {
        flushSync(() => setDrag(null));
      }
      finish();
    };
    const onKey = (key: KeyboardEvent): void => {
      if (key.key === "Escape" && current.started) {
        key.preventDefault();
        suppressClick.current = true;
        setTimeout(() => {
          suppressClick.current = false;
        }, 0);
        onCancel();
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onCancel);
    listeners.current = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onCancel);
    };
  };

  const consumeClick = (): boolean => {
    const consumed = suppressClick.current;
    suppressClick.current = false;
    return consumed;
  };

  return { drag, snap, onTabPointerDown, consumeClick };
};
