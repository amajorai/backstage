import { VolumeX } from "lucide-react";
import { select as playSelect } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import {
  msToPx,
  TIMELINE_START_PX,
} from "@/studio/components/timeline-geometry";
import { formatPercent } from "@/studio/lib/format";
import { clipOutputDuration } from "@/studio/lib/timeline";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";
import type { Clip } from "@/studio/types";

interface ClipAudioBlocksProps {
  clips: readonly Clip[];
  pxPerSecond: number;
}

/**
 * The sound of each clip on the recording's audio lane, lined up with its
 * clip. Selecting one opens its volume, mute and fades in the inspector,
 * without touching the picture.
 */
export const ClipAudioBlocks = ({
  clips,
  pxPerSecond,
}: ClipAudioBlocksProps) => {
  const store = useVideoEditorStore();
  const selection = useVideoEditor((state) => state.selection);
  let elapsedMs = 0;
  return (
    <ul aria-label="Clip audio" className="contents">
      {clips.map((clip, index) => {
        const start = elapsedMs;
        const durationMs = clipOutputDuration(clip);
        elapsedMs += durationMs;
        const selected =
          selection?.kind === "audio" && selection.id === clip.id;
        const volume = clip.volume ?? 1;
        let level: string | null = null;
        if (clip.muted) {
          level = "Muted";
        } else if (volume !== 1) {
          level = formatPercent(volume);
        }
        return (
          <li className="contents" key={clip.id}>
            <button
              aria-label={`Audio of clip ${index + 1}${level ? `, ${level}` : ""}`}
              aria-pressed={selected}
              className={cn(
                "absolute top-1 bottom-1 flex select-none items-start justify-end overflow-hidden rounded-md border p-0.5 transition-colors",
                selected
                  ? "border-emerald-500 ring-2 ring-emerald-500/60"
                  : "border-emerald-500/25 hover:border-emerald-500/60 hover:bg-emerald-500/10",
                clip.muted && "bg-foreground/5"
              )}
              data-clip-audio={clip.id}
              onClick={() => {
                playSelect();
                store.getState().select({ kind: "audio", id: clip.id });
              }}
              style={{
                left: TIMELINE_START_PX + msToPx(start, pxPerSecond),
                width: Math.max(4, msToPx(durationMs, pxPerSecond)),
              }}
              type="button"
            >
              {level && (
                <span className="flex items-center gap-0.5 rounded bg-background/80 px-1 font-medium text-[10px] text-foreground/80 tabular-nums leading-4">
                  {clip.muted && (
                    <VolumeX aria-hidden="true" className="size-2.5" />
                  )}
                  {level}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
};
