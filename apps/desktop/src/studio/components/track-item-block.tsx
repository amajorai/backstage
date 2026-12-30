import { AudioLines, Image, Shapes, Type } from "lucide-react";
import type { KeyboardEvent } from "react";
import { select as playSelect } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import {
  msToPx,
  pxToMs,
  TIMELINE_START_PX,
} from "@/studio/components/timeline-geometry";
import { usePointerDrag } from "@/studio/components/use-pointer-drag";
import { hasRoomAt, itemDuration, itemEnd } from "@/studio/lib/editing/tracks";
import { formatTime } from "@/studio/lib/format";
import { useVideoEditorStore } from "@/studio/stores/video-editor-store";
import type { TrackItem, TrackKind } from "@/studio/types";

/** Keyboard nudge of an item, in output milliseconds. */
const KEY_STEP_MS = 100;
const KEY_STEP_LARGE_MS = 1000;

interface TrackItemBlockProps {
  item: TrackItem;
  trackId: string;
  trackKind: TrackKind;
  pxPerSecond: number;
  selected: boolean;
  locked: boolean;
  /** Dimmed: the lane is hidden or muted. */
  dimmed: boolean;
}

interface ItemDragContext {
  start: number;
  end: number;
  pxPerSecond: number;
  /** Where a move points to while another item is there: used on release. */
  busyStart: number | null;
}

/** What a block shows: the first line of a title, or the kind of item. */
export const itemName = (item: TrackItem): string => {
  if (item.type === "text") {
    const firstLine = item.text.content.split("\n")[0]?.trim();
    return firstLine ? firstLine : "Empty title";
  }
  if (item.type === "shape") {
    return "Shape";
  }
  return "Media";
};

const ItemIcon = ({ item, kind }: { item: TrackItem; kind: TrackKind }) => {
  if (item.type === "text") {
    return <Type aria-hidden="true" className="size-3 shrink-0" />;
  }
  if (item.type === "shape") {
    return <Shapes aria-hidden="true" className="size-3 shrink-0" />;
  }
  return kind === "audio" ? (
    <AudioLines aria-hidden="true" className="size-3 shrink-0" />
  ) : (
    <Image aria-hidden="true" className="size-3 shrink-0" />
  );
};

/**
 * One item on an overlay or audio lane: click to select, drag to move, drag
 * an edge to trim. Arrow keys nudge it. A locked lane only selects.
 */
export const TrackItemBlock = ({
  item,
  trackId,
  trackKind,
  pxPerSecond,
  selected,
  locked,
  dimmed,
}: TrackItemBlockProps) => {
  const store = useVideoEditorStore();
  const name = itemName(item);
  const durationMs = itemDuration(item);
  const left = TIMELINE_START_PX + msToPx(item.start, pxPerSecond);
  const width = Math.max(8, msToPx(durationMs, pxPerSecond));

  const beginDrag = (): ItemDragContext | null => {
    store.getState().select({ kind: "item", id: item.id });
    if (locked) {
      return null;
    }
    store.getState().setPlaying(false);
    return {
      start: item.start,
      end: itemEnd(item),
      pxPerSecond,
      busyStart: null,
    };
  };

  const move = usePointerDrag<ItemDragContext>({
    historyLabel: "Move item",
    onStart: beginDrag,
    onMove: (context, dx) => {
      const state = store.getState();
      const start = Math.max(
        0,
        Math.round(context.start + pxToMs(dx, context.pxPerSecond))
      );
      // Dropping on a busy spot puts the item on another lane. Doing that
      // while it only passes over the spot would end the drag there.
      if (hasRoomAt(state.edit, item.id, start)) {
        context.busyStart = null;
        state.moveTrackItem(item.id, start, trackId);
      } else {
        context.busyStart = start;
      }
    },
    onEnd: ({ busyStart }) => {
      if (busyStart !== null) {
        store.getState().moveTrackItem(item.id, busyStart, trackId);
      }
    },
  });
  const trimStart = usePointerDrag<ItemDragContext>({
    historyLabel: "Trim item",
    onStart: beginDrag,
    onMove: (context, dx) =>
      store
        .getState()
        .setTrackItemEdge(
          item.id,
          "start",
          context.start + pxToMs(dx, context.pxPerSecond)
        ),
  });
  const trimEnd = usePointerDrag<ItemDragContext>({
    historyLabel: "Trim item",
    onStart: beginDrag,
    onMove: (context, dx) =>
      store
        .getState()
        .setTrackItemEdge(
          item.id,
          "end",
          context.end + pxToMs(dx, context.pxPerSecond)
        ),
  });

  const onKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    edge: "move" | "start" | "end"
  ) => {
    if (locked || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? KEY_STEP_LARGE_MS : KEY_STEP_MS;
    const delta = event.key === "ArrowLeft" ? -step : step;
    const state = store.getState();
    if (edge === "move") {
      state.moveTrackItem(item.id, item.start + delta, trackId);
    } else if (edge === "start") {
      state.setTrackItemEdge(item.id, "start", item.start + delta);
    } else {
      state.setTrackItemEdge(item.id, "end", itemEnd(item) + delta);
    }
  };

  const handle =
    "absolute top-0 bottom-0 flex w-2 cursor-ew-resize touch-none items-center justify-center bg-foreground/50 transition-opacity focus-visible:opacity-100 group-hover:opacity-100";
  const isTitle = item.type === "text";

  return (
    <div
      className="group absolute top-1 bottom-1"
      data-item-id={item.id}
      style={{ left, width }}
    >
      <button
        aria-label={`${isTitle ? "Title" : "Item"} "${name}", ${formatTime(durationMs)}${
          locked ? ", locked" : ". Drag to move, arrow keys nudge."
        }`}
        aria-pressed={selected}
        className={cn(
          "flex h-full w-full touch-none select-none items-center gap-1.5 overflow-hidden rounded-md border px-2 text-left font-medium text-[11px] transition-colors",
          locked ? "cursor-default" : "cursor-grab active:cursor-grabbing",
          isTitle
            ? "border-violet-500/70 bg-violet-500/25 text-violet-950 hover:bg-violet-500/35 dark:text-violet-50"
            : "border-sky-500/70 bg-sky-500/25 text-sky-950 hover:bg-sky-500/35 dark:text-sky-50",
          selected &&
            (isTitle
              ? "ring-2 ring-violet-500 ring-offset-1 ring-offset-background"
              : "ring-2 ring-sky-500 ring-offset-1 ring-offset-background"),
          dimmed && "opacity-45"
        )}
        onClick={() => {
          playSelect();
          store.getState().select({ kind: "item", id: item.id });
        }}
        onKeyDown={(event) => onKeyDown(event, "move")}
        type="button"
        {...move}
      >
        <ItemIcon item={item} kind={trackKind} />
        <span className="truncate">{name}</span>
      </button>
      {!locked && (
        <>
          <button
            aria-label={`Trim start of ${name}`}
            className={cn(
              handle,
              "left-0 rounded-l-md",
              selected ? "opacity-100" : "opacity-0"
            )}
            onKeyDown={(event) => onKeyDown(event, "start")}
            type="button"
            {...trimStart}
          />
          <button
            aria-label={`Trim end of ${name}`}
            className={cn(
              handle,
              "right-0 rounded-r-md",
              selected ? "opacity-100" : "opacity-0"
            )}
            onKeyDown={(event) => onKeyDown(event, "end")}
            type="button"
            {...trimEnd}
          />
        </>
      )}
    </div>
  );
};
