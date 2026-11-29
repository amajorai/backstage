import type { KeyboardEvent } from "react";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import {
  msToPx,
  pxToMs,
  TIMELINE_START_PX,
} from "@/studio/components/timeline-geometry";
import { usePointerDrag } from "@/studio/components/use-pointer-drag";
import { formatSpeed, formatTime, frameMs } from "@/studio/lib/format";
import { clipOutputDuration } from "@/studio/lib/timeline";
import { useVideoEditorStore } from "@/studio/stores/video-editor-store";
import type { Clip } from "@/studio/types";

interface ClipItemProps {
  clip: Clip;
  index: number;
  /** Output time at which the clip starts. */
  outputStartMs: number;
  pxPerSecond: number;
  selected: boolean;
  fps: number;
}

interface TrimContext {
  sourceStart: number;
  sourceEnd: number;
  speed: number;
  pxPerSecond: number;
}

/** One clip on the clip track, with trim handles on both edges. */
export const ClipItem = ({
  clip,
  index,
  outputStartMs,
  pxPerSecond,
  selected,
  fps,
}: ClipItemProps) => {
  const store = useVideoEditorStore();
  const durationMs = clipOutputDuration(clip);
  const left = TIMELINE_START_PX + msToPx(outputStartMs, pxPerSecond);
  const width = Math.max(4, msToPx(durationMs, pxPerSecond));
  const name = `Clip ${index + 1}`;

  const startTrim = (): TrimContext => {
    store.getState().select({ kind: "clip", id: clip.id });
    store.getState().setPlaying(false);
    return {
      sourceStart: clip.sourceStart,
      sourceEnd: clip.sourceEnd,
      speed: clip.speed,
      pxPerSecond,
    };
  };

  const trimStart = usePointerDrag<TrimContext>({
    historyLabel: "Trim clip",
    onStart: startTrim,
    onMove: (context, dx) => {
      const deltaSource = pxToMs(dx, context.pxPerSecond) * context.speed;
      store
        .getState()
        .trimClipStart(clip.id, context.sourceStart + deltaSource);
    },
  });

  const trimEnd = usePointerDrag<TrimContext>({
    historyLabel: "Trim clip",
    onStart: startTrim,
    onMove: (context, dx) => {
      const deltaSource = pxToMs(dx, context.pxPerSecond) * context.speed;
      store.getState().trimClipEnd(clip.id, context.sourceEnd + deltaSource);
    },
  });

  const onHandleKey = (
    event: KeyboardEvent<HTMLButtonElement>,
    edge: "start" | "end"
  ) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const step = (event.shiftKey ? 1000 : frameMs(fps)) * clip.speed;
    const delta = event.key === "ArrowLeft" ? -step : step;
    const state = store.getState();
    if (edge === "start") {
      state.trimClipStart(clip.id, clip.sourceStart + delta);
    } else {
      state.trimClipEnd(clip.id, clip.sourceEnd + delta);
    }
  };

  return (
    <div className="group absolute top-1.5 bottom-1.5" style={{ left, width }}>
      <button
        aria-label={`${name}, ${formatTime(durationMs)}${
          clip.speed === 1 ? "" : `, speed ${formatSpeed(clip.speed)}`
        }`}
        aria-pressed={selected}
        className={cn(
          "flex h-full w-full select-none items-center overflow-hidden rounded-lg border px-3.5 text-left text-xs transition-colors",
          selected
            ? "border-foreground/60 bg-foreground/15 text-foreground ring-2 ring-foreground/15"
            : "border-foreground/15 bg-foreground/[0.07] text-foreground/80 hover:bg-foreground/10"
        )}
        onClick={() => {
          sounds.select();
          store.getState().select({ kind: "clip", id: clip.id });
        }}
        type="button"
      >
        <span className="truncate font-medium">{name}</span>
        <span className="ml-2 shrink-0 text-[11px] tabular-nums opacity-60">
          {formatTime(durationMs)}
        </span>
        {clip.speed !== 1 && (
          <span className="ml-2 shrink-0 rounded-full bg-amber-500/20 px-1.5 py-px font-medium text-[11px] text-amber-700 dark:text-amber-300">
            {formatSpeed(clip.speed)}
          </span>
        )}
      </button>
      <button
        aria-label={`Trim start of ${name}`}
        className={cn(
          "absolute top-0 bottom-0 left-0 flex w-2.5 cursor-ew-resize touch-none items-center justify-center rounded-l-lg bg-foreground/60 transition-opacity focus-visible:opacity-100 group-hover:opacity-100",
          selected ? "opacity-100" : "opacity-0"
        )}
        onKeyDown={(event) => onHandleKey(event, "start")}
        title="Drag to trim the start"
        type="button"
        {...trimStart}
      >
        <span className="h-4 w-0.5 rounded-full bg-background/90" />
      </button>
      <button
        aria-label={`Trim end of ${name}`}
        className={cn(
          "absolute top-0 right-0 bottom-0 flex w-2.5 cursor-ew-resize touch-none items-center justify-center rounded-r-lg bg-foreground/60 transition-opacity focus-visible:opacity-100 group-hover:opacity-100",
          selected ? "opacity-100" : "opacity-0"
        )}
        onKeyDown={(event) => onHandleKey(event, "end")}
        title="Drag to trim the end"
        type="button"
        {...trimEnd}
      >
        <span className="h-4 w-0.5 rounded-full bg-background/90" />
      </button>
    </div>
  );
};
