"use client";

/*
 * The small bits of script the transitions.dev recipes in motion.css need.
 * CSS does the moving; these only measure, swap and replay.
 */

import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

const useIsoLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

function cssMs(el: Element, name: string, fallback: number) {
  const raw = getComputedStyle(el).getPropertyValue(name).trim();
  const n = Number.parseFloat(raw);
  if (Number.isNaN(n)) {
    return fallback;
  }
  return raw.endsWith("ms") ? n : n * 1000;
}

function movePill(pill: HTMLElement, animate: boolean) {
  const bar = pill.parentElement;
  const tab = bar?.querySelector<HTMLElement>(
    ":scope > [data-on]:not(.t-tabs-pill)"
  );
  if (!(bar && tab)) {
    pill.style.opacity = "0";
    return;
  }
  const write = () => {
    pill.style.opacity = "";
    pill.style.transform = `translateX(${tab.offsetLeft}px)`;
    pill.style.width = `${tab.offsetWidth}px`;
    pill.style.setProperty("--pill-y", `${tab.offsetTop}px`);
    pill.style.setProperty("--pill-h", `${tab.offsetHeight}px`);
  };
  if (animate) {
    write();
  } else {
    const prev = pill.style.transition;
    pill.style.transition = "none";
    write();
    pill.getBoundingClientRect(); // forces the snap to paint first
    pill.style.transition = prev;
  }
  // Until now the picked option paints its own fill, so the server HTML
  // looks right before this runs. From here the pill carries it.
  bar.dataset.pill = "";
}

/**
 * Tabs sliding. Put it inside a row of options; it slides to whichever
 * child has data-on. It snaps without a tween on first paint and resize.
 */
export function TabsPill({
  active,
  className,
}: {
  /** Anything that changes when the picked option changes. */
  active: unknown;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);

  // A change of option slides; the first paint snaps.
  useIsoLayoutEffect(() => {
    const pill = ref.current;
    if (pill) {
      movePill(pill, placed.current);
      placed.current = true;
    }
  }, [active]);

  // A change of size snaps, so the pill never lags behind a reflow. The
  // observer reports once as it starts; that report is skipped.
  useEffect(() => {
    const pill = ref.current;
    const bar = pill?.parentElement;
    if (!(pill && bar)) {
      return;
    }
    let width = bar.offsetWidth;
    const ro = new ResizeObserver(() => {
      if (bar.offsetWidth !== width) {
        width = bar.offsetWidth;
        movePill(pill, false);
      }
    });
    ro.observe(bar);
    return () => ro.disconnect();
  }, []);

  return (
    <span aria-hidden="true" className={className ?? "t-tabs-pill"} ref={ref} />
  );
}

/**
 * Text states swap. When the text changes, the old words lift out, then
 * the new ones rise in. No blur: text on this site never blurs.
 */
export function SwapText({ children }: { children: string }) {
  const [shown, setShown] = useState(children);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || children === shown) {
      return;
    }
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (reduced) {
      setShown(children);
      return;
    }
    el.classList.add("is-exit");
    const id = window.setTimeout(
      () => {
        el.classList.remove("is-exit");
        el.classList.add("is-enter-start");
        setShown(children);
        requestAnimationFrame(() => {
          el.getBoundingClientRect(); // replays from the enter pose
          el.classList.remove("is-enter-start");
        });
      },
      cssMs(el, "--text-swap-dur", 150)
    );
    return () => window.clearTimeout(id);
  }, [children, shown]);

  return (
    <span className="t-text-swap" ref={ref}>
      {shown}
    </span>
  );
}

/** Icon swap: two icons in one slot, `on` picks the second. */
export function SwapIcon({
  a,
  b,
  on,
}: {
  a: ReactNode;
  b: ReactNode;
  on: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className="t-icon-swap"
      data-state={on ? "b" : "a"}
    >
      <span className="t-icon" data-icon="a">
        {a}
      </span>
      <span className="t-icon" data-icon="b">
        {b}
      </span>
    </span>
  );
}

/**
 * Number subtle change. Each character keeps its own slot; only the ones
 * that changed roll up, the rest stay still.
 */
export function SubtleNumber({ value }: { value: string }) {
  const prev = useRef(value);
  const [slots, setSlots] = useState(() =>
    [...value].map((ch) => ({ ch, old: null as string | null, n: 0 }))
  );

  useEffect(() => {
    const before = prev.current;
    prev.current = value;
    if (before === value) {
      return;
    }
    setSlots((current) =>
      [...value].map((ch, i) => {
        const was = before[i];
        const slot = current[i];
        if (was === ch) {
          return { ch, old: null, n: slot?.n ?? 0 };
        }
        return { ch, old: was ?? null, n: (slot?.n ?? 0) + 1 };
      })
    );
  }, [value]);

  return (
    <span className="t-subtle-number">
      {slots.map((slot, i) => (
        <span
          className={
            slot.old === null ? "t-subtle-slot" : "t-subtle-slot is-animating"
          }
          // A new key replays the roll each time this digit changes.
          key={`${i}-${slot.n}`}
        >
          {slot.old === null ? null : (
            <span aria-hidden="true" className="t-subtle-old">
              {slot.old}
            </span>
          )}
          <span className="t-subtle-new">{slot.ch}</span>
        </span>
      ))}
    </span>
  );
}

/** A tick that strokes itself on when `checked`, for the check-draw recipe. */
export function DrawCheck({
  checked,
  className,
  size = 12,
  strokeWidth = 2.6,
}: {
  checked: boolean;
  className?: string;
  size?: number;
  /** In the 16-unit drawing, not in pixels. */
  strokeWidth?: number;
}) {
  // Held undrawn for one frame, so a tick that arrives checked still draws.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setArmed(true));
    return () => cancelAnimationFrame(id);
  }, []);

  return (
    <span
      aria-hidden="true"
      className={className ? `t-check ${className}` : "t-check"}
      data-checked={checked && armed ? "" : undefined}
      // The tick's path is just under 15 units long; one more hides it fully.
      style={{ "--check-len": 16 } as CSSProperties}
    >
      <svg
        aria-hidden="true"
        fill="none"
        height={size}
        viewBox="0 0 16 16"
        width={size}
      >
        <path
          d="M3 8.5 6.5 12 13 4.5"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={strokeWidth}
        />
      </svg>
    </span>
  );
}
