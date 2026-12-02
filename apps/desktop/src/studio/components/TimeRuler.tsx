import { type KeyboardEvent, memo, useRef } from "react";
import {
  msToPx,
  TIMELINE_START_PX,
  timeAtClientX,
} from "@/studio/components/timeline-geometry";
import { usePlayheadEffect } from "@/studio/components/use-playhead-effect";
import { usePointerDrag } from "@/studio/components/use-pointer-drag";
import { formatRulerLabel, formatTime, rulerSteps } from "@/studio/lib/format";
import { useVideoEditorStore } from "@/studio/stores/video-editor-store";

/** Ticks drawn beyond the given window on each side (CSS px). */
const OVERSCAN_PX = 120;
const KEY_STEP_MS = 1000;

interface TimeRulerProps {
  durationMs: number;
  pxPerSecond: number;
  /** Left edge and width of the part to draw ticks for (CSS px of content). */
  scrollLeft: number;
  viewportWidth: number;
}

interface Tick {
  ms: number;
  major: boolean;
}

const visibleTicks = (
  durationMs: number,
  pxPerSecond: number,
  scrollLeft: number,
  viewportWidth: number
): { ticks: Tick[]; majorMs: number } => {
  const { majorMs, minorMs } = rulerSteps(pxPerSecond);
  const fromMs = Math.max(
    0,
    ((scrollLeft - OVERSCAN_PX - TIMELINE_START_PX) / pxPerSecond) * 1000
  );
  const toMs = Math.min(
    durationMs,
    ((scrollLeft + viewportWidth + OVERSCAN_PX) / pxPerSecond) * 1000
  );
  const ticks: Tick[] = [];
  const first = Math.floor(fromMs / minorMs);
  const last = Math.ceil(toMs / minorMs);
  for (let index = first; index <= last; index++) {
    const ms = index * minorMs;
    if (ms > durationMs) {
      break;
    }
    ticks.push({ ms, major: ms % majorMs === 0 });
  }
  return { ticks, majorMs };
};

/** Time ruler. Press and drag on it to scrub. */
export const TimeRuler = memo(
  ({ durationMs, pxPerSecond, scrollLeft, viewportWidth }: TimeRulerProps) => {
    const store = useVideoEditorStore();
    const sliderRef = useRef<HTMLDivElement>(null);
    // The slider value follows the playhead without a render per frame.
    usePlayheadEffect((playheadMs) => {
      const element = sliderRef.current;
      if (element) {
        element.setAttribute("aria-valuenow", String(Math.round(playheadMs)));
        element.setAttribute("aria-valuetext", formatTime(playheadMs));
      }
    });
    const { ticks, majorMs } = visibleTicks(
      durationMs,
      pxPerSecond,
      scrollLeft,
      viewportWidth
    );

    const scrubTo = (clientX: number, element: HTMLElement) => {
      store
        .getState()
        .setPlayhead(
          timeAtClientX(clientX, element, store.getState().pxPerSecond)
        );
    };

    const drag = usePointerDrag<true>({
      onStart: (event) => {
        store.getState().setPlaying(false);
        scrubTo(event.clientX, event.currentTarget);
        return true;
      },
      onMove: (_context, _dx, event) => {
        scrubTo(event.clientX, event.currentTarget);
      },
    });

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
      const state = store.getState();
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        event.stopPropagation();
        const direction = event.key === "ArrowLeft" ? -1 : 1;
        state.setPlayhead(state.playheadMs + direction * KEY_STEP_MS);
      } else if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        event.stopPropagation();
        state.setPlaying(false);
        state.setPlayhead(event.key === "Home" ? 0 : durationMs);
      }
    };

    return (
      <div
        aria-label="Playhead position"
        aria-valuemax={Math.round(durationMs)}
        aria-valuemin={0}
        aria-valuenow={0}
        className="relative h-6 w-full cursor-pointer touch-none select-none overflow-hidden border-border border-b bg-muted/30 focus-visible:outline-2 focus-visible:outline-ring"
        onKeyDown={onKeyDown}
        ref={sliderRef}
        role="slider"
        tabIndex={0}
        {...drag}
      >
        {ticks.map((tick) => {
          const left = TIMELINE_START_PX + msToPx(tick.ms, pxPerSecond);
          return (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute bottom-0"
              key={tick.ms}
              style={{ left }}
            >
              <div
                className={
                  tick.major
                    ? "h-2.5 w-px bg-muted-foreground/60"
                    : "h-1 w-px bg-muted-foreground/30"
                }
              />
              {tick.major && (
                <span className="absolute bottom-2.5 left-1 whitespace-nowrap font-mono text-[10px] text-muted-foreground tabular-nums">
                  {formatRulerLabel(tick.ms, majorMs)}
                </span>
              )}
            </div>
          );
        })}
      </div>
    );
  }
);
TimeRuler.displayName = "TimeRuler";
