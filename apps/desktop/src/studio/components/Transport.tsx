import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaContent,
  CredenzaTrigger,
} from "@repo/ui/credenza";
import {
  ChevronFirst,
  ChevronLast,
  Maximize2,
  Pause,
  Play,
  Plus,
  Scissors,
  StepBack,
  StepForward,
  Type,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { memo, useRef, useState } from "react";
import * as sounds from "@/lib/sounds";
import { TitlePresetGallery } from "@/studio/components/title-preset-gallery";
import { usePlayheadEffect } from "@/studio/components/use-playhead-effect";
import { timelineDuration } from "@/studio/lib/editing/frame";
import { formatSpeed, formatTime, frameMs } from "@/studio/lib/format";
import { outputToSource } from "@/studio/lib/timeline";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";

/** Each zoom button step multiplies or divides the timeline scale by this. */
const TIMELINE_ZOOM_STEP = 1.5;

/** Current time. Written straight to the DOM: it changes on every frame. */
const PlayheadTime = () => {
  const ref = useRef<HTMLSpanElement>(null);
  const lastText = useRef("");
  usePlayheadEffect((playheadMs) => {
    const text = formatTime(playheadMs);
    if (ref.current && text !== lastText.current) {
      lastText.current = text;
      ref.current.textContent = text;
    }
  });
  return <span aria-label="Current time" ref={ref} role="timer" />;
};

/** Speed of the clip under the playhead; renders only when that speed changes. */
const SpeedBadge = () => {
  const speed = useVideoEditor(
    (state) =>
      outputToSource(state.edit.clips, state.playheadMs)?.clip.speed ?? 1
  );
  if (speed === 1) {
    return null;
  }
  return (
    <span
      className="ml-2 rounded-full bg-amber-500/15 px-2 py-0.5 font-medium text-[11px] text-amber-600 dark:text-amber-400"
      title="Speed of the clip under the playhead"
    >
      {formatSpeed(speed)}
    </span>
  );
};

/** "Title": picks a title design and adds it at the playhead. */
const AddTitleButton = () => {
  const store = useVideoEditorStore();
  const [open, setOpen] = useState(false);
  return (
    <Credenza onOpenChange={setOpen} open={open} variant="popover">
      <CredenzaTrigger asChild>
        <Button
          aria-label="Add title at playhead"
          size="sm"
          title="Add title at playhead (T)"
          variant="ghost"
        >
          <Type />
          <span className="text-xs">Title</span>
        </Button>
      </CredenzaTrigger>
      <CredenzaContent align="end" className="w-96 gap-3 p-3" side="top" title="Add a title">
        <p className="font-medium text-sm in-drawer:hidden">Add a title</p>
        <TitlePresetGallery
          onPick={(look) => {
            sounds.click();
            store.getState().addTitle(look);
            setOpen(false);
          }}
          verb="Add"
        />
      </CredenzaContent>
    </Credenza>
  );
};

/** Play controls, time readout and timeline tools, above the timeline. */
export const Transport = memo(() => {
  const store = useVideoEditorStore();
  const playing = useVideoEditor((state) => state.playing);
  const durationMs = useVideoEditor((state) => timelineDuration(state.edit));
  const fps = useVideoEditor((state) => state.project.sources.display.fps);
  const frame = frameMs(fps);

  const step = (deltaMs: number) => {
    const state = store.getState();
    state.setPlaying(false);
    state.setPlayhead(state.playheadMs + deltaMs);
  };

  return (
    <div className="flex h-11 shrink-0 items-center gap-1 px-3">
      <Button
        aria-label="Go to start"
        onClick={() => {
          store.getState().setPlayhead(0);
        }}
        size="icon-sm"
        title="Go to start (Home)"
        variant="ghost"
      >
        <ChevronFirst />
      </Button>
      <Button
        aria-label="Previous frame"
        onClick={() => step(-frame)}
        size="icon-sm"
        title="Previous frame (Left)"
        variant="ghost"
      >
        <StepBack />
      </Button>
      <Button
        aria-label={playing ? "Pause" : "Play"}
        onClick={() => {
          sounds.click();
          store.getState().togglePlaying();
        }}
        size="icon-sm"
        title={playing ? "Pause (Space)" : "Play (Space)"}
        variant="muted"
      >
        {playing ? <Pause /> : <Play />}
      </Button>
      <Button
        aria-label="Next frame"
        onClick={() => step(frame)}
        size="icon-sm"
        title="Next frame (Right)"
        variant="ghost"
      >
        <StepForward />
      </Button>
      <Button
        aria-label="Go to end"
        onClick={() => {
          store.getState().setPlaying(false);
          store.getState().setPlayhead(durationMs);
        }}
        size="icon-sm"
        title="Go to end (End)"
        variant="ghost"
      >
        <ChevronLast />
      </Button>

      <p className="ml-2 select-none font-medium text-[13px] tabular-nums tracking-tight">
        <PlayheadTime />
        <span className="text-muted-foreground"> / </span>
        <span className="text-muted-foreground" title="Duration">
          {formatTime(durationMs)}
        </span>
      </p>
      <SpeedBadge />

      <div className="ml-auto flex items-center gap-1">
        <Button
          aria-label="Split at playhead"
          onClick={() => {
            sounds.click();
            store.getState().splitAtPlayhead();
          }}
          size="sm"
          title="Split at playhead (S)"
          variant="ghost"
        >
          <Scissors />
          <span className="text-xs">Split</span>
        </Button>
        <Button
          aria-label="Add zoom at playhead"
          onClick={() => {
            sounds.click();
            store.getState().addZoomAtPlayhead();
          }}
          size="sm"
          title="Add zoom at playhead (Z)"
          variant="ghost"
        >
          <Plus />
          <span className="text-xs">Zoom</span>
        </Button>
        <AddTitleButton />
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
        <Button
          aria-label="Zoom timeline out"
          onClick={() => {
            const state = store.getState();
            state.setPxPerSecond(state.pxPerSecond / TIMELINE_ZOOM_STEP);
          }}
          size="icon-sm"
          title="Zoom timeline out (Ctrl + wheel)"
          variant="ghost"
        >
          <ZoomOut />
        </Button>
        <Button
          aria-label="Zoom timeline in"
          onClick={() => {
            const state = store.getState();
            state.setPxPerSecond(state.pxPerSecond * TIMELINE_ZOOM_STEP);
          }}
          size="icon-sm"
          title="Zoom timeline in (Ctrl + wheel)"
          variant="ghost"
        >
          <ZoomIn />
        </Button>
        <Button
          aria-label="Fit timeline to window"
          onClick={() => store.getState().fitTimeline()}
          size="icon-sm"
          title="Fit timeline"
          variant="ghost"
        >
          <Maximize2 />
        </Button>
      </div>
    </div>
  );
});
Transport.displayName = "Transport";
