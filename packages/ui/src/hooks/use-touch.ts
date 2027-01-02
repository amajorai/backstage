"use client";

import {
  type MouseEvent,
  type TouchEvent,
  useEffect,
  useRef,
  useState,
} from "react";

// Touch moves people know from phone apps. Each one is a second way to do
// what a button next to it does.

/** The edges of the screen belong to the phone's own Back gesture, in px. */
const EDGE = 24;
const SWIPE = { far: 60, quick: 700 };
const HOLD = { slip: 10, time: 450 };
/** How far a list is pulled down before it loads again, in px. */
const PULL = 140;
const SIDEWAYS = /auto|scroll/;
const OWN_TOUCH = "input[type='range'], [role='slider'], canvas";

/** Whether something under the finger scrolls to the side by itself. */
function scrollsSideways(target: Element, until: Element): boolean {
  let at: Element | null = target;
  while (at && at !== until) {
    if (
      at.scrollWidth > at.clientWidth + 1 &&
      SIDEWAYS.test(getComputedStyle(at).overflowX)
    ) {
      return true;
    }
    at = at.parentElement;
  }
  return false;
}

/** The item `step` places on from `current`; none past either end. */
export function neighbour<T>(
  items: readonly T[],
  current: T,
  step: number
): T | undefined {
  const at = items.indexOf(current);
  return at < 0 ? undefined : items[at + step];
}

/**
 * A quick move to the side goes one step on (1) or back (-1). Put the
 * handlers on the panel that changes, not on its row of tabs.
 */
export function useSwipe(onStep: (step: 1 | -1) => void) {
  const from = useRef<{ at: number; x: number; y: number } | null>(null);
  return {
    onTouchCancel() {
      from.current = null;
    },
    onTouchEnd(event: TouchEvent) {
      const start = from.current;
      from.current = null;
      if (!start) {
        return;
      }
      const [touch] = Array.from(event.changedTouches);
      const across = touch.clientX - start.x;
      const down = touch.clientY - start.y;
      if (
        Math.abs(across) > SWIPE.far &&
        Math.abs(across) > 2 * Math.abs(down) &&
        event.timeStamp - start.at < SWIPE.quick
      ) {
        onStep(across < 0 ? 1 : -1);
      }
    },
    onTouchStart(event: TouchEvent) {
      const [touch] = Array.from(event.touches);
      const target = event.target as Element;
      const own =
        event.touches.length > 1 ||
        touch.clientX < EDGE ||
        touch.clientX > window.innerWidth - EDGE ||
        // A drawer opened from here is elsewhere on the page.
        !event.currentTarget.contains(target) ||
        target.closest(OWN_TOUCH) ||
        scrollsSideways(target, event.currentTarget);
      from.current = own
        ? null
        : { at: event.timeStamp, x: touch.clientX, y: touch.clientY };
    },
  };
}

/**
 * Holding a row or a card opens the menu of its three dots. The tap that
 * would follow the hold does nothing.
 */
export function useHoldMenu() {
  const timer = useRef(0);
  const from = useRef({ x: 0, y: 0 });
  const held = useRef(false);
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return {
    onClickCapture(event: MouseEvent) {
      if (held.current && event.isTrusted) {
        event.preventDefault();
        event.stopPropagation();
      }
      held.current = false;
    },
    onContextMenu(event: MouseEvent) {
      // Android's own menu for a held picture or link.
      if (held.current) {
        event.preventDefault();
      }
    },
    onTouchCancel: stop,
    onTouchEnd(event: TouchEvent) {
      stop();
      if (held.current) {
        event.preventDefault();
        held.current = false;
      }
    },
    onTouchMove(event: TouchEvent) {
      const [touch] = Array.from(event.touches);
      const { x, y } = from.current;
      if (Math.hypot(touch.clientX - x, touch.clientY - y) > HOLD.slip) {
        stop();
      }
    },
    onTouchStart(event: TouchEvent) {
      stop();
      held.current = false;
      const row = event.currentTarget;
      if (event.touches.length > 1 || !row.contains(event.target as Element)) {
        return;
      }
      const [touch] = Array.from(event.touches);
      from.current = { x: touch.clientX, y: touch.clientY };
      timer.current = window.setTimeout(() => {
        const dots = row.querySelector<HTMLElement>(
          "[data-slot='dropdown-menu-trigger']"
        );
        if (dots && !dots.matches(":disabled")) {
          dots.click();
          held.current = true;
          navigator.vibrate?.(12);
        }
      }, HOLD.time);
    },
  };
}

/**
 * Pulling the page down from its top runs `run`. Says how far it is pulled,
 * from 0 to 1, and whether `run` is at work. The browser's own pull, which
 * loads the whole page again, rests meanwhile.
 */
export function usePull(run: () => Promise<unknown>) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  }, [run]);

  useEffect(() => {
    const page = document.documentElement;
    const before = page.style.overscrollBehaviorY;
    page.style.overscrollBehaviorY = "contain";
    const stop = new AbortController();
    const quiet = { passive: true, signal: stop.signal };
    let from: { x: number; y: number } | null = null;
    let far = 0;
    const rest = () => {
      from = null;
      far = 0;
      setPull(0);
    };
    window.addEventListener(
      "touchstart",
      ({ touches }) => {
        rest();
        if (
          window.scrollY <= 0 &&
          touches.length === 1 &&
          !document.querySelector("[role='dialog'], [role='alertdialog']")
        ) {
          from = { x: touches[0].clientX, y: touches[0].clientY };
        }
      },
      quiet
    );
    window.addEventListener(
      "touchmove",
      ({ touches }) => {
        if (!from) {
          return;
        }
        const down = touches[0].clientY - from.y;
        const across = Math.abs(touches[0].clientX - from.x);
        if (far === 0 && (down < 0 || across > down)) {
          from = null;
          return;
        }
        const next = Math.max(0, Math.min(1, down / PULL));
        if (next === 1 && far < 1) {
          navigator.vibrate?.(8);
        }
        far = next;
        setPull(next);
      },
      quiet
    );
    window.addEventListener(
      "touchend",
      () => {
        const enough = far >= 1;
        rest();
        if (enough) {
          setBusy(true);
          latest.current().finally(() => setBusy(false));
        }
      },
      quiet
    );
    window.addEventListener("touchcancel", rest, quiet);
    return () => {
      stop.abort();
      page.style.overscrollBehaviorY = before;
    };
  }, []);
  return { busy, pull };
}
