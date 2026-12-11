import { Button } from "@repo/ui/button";
import { Scissors, Trash2 } from "lucide-react";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { InspectorSection } from "@/studio/components/InspectorSection";
import { SliderField } from "@/studio/components/SliderField";
import { TransitionField } from "@/studio/components/transition-field";
import { formatSpeed, formatTime } from "@/studio/lib/format";
import { clipOutputDuration } from "@/studio/lib/timeline";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";
import { MAX_CLIP_SPEED, MIN_CLIP_SPEED } from "@/studio/types";

const SPEED_PRESETS = [0.5, 1, 1.5, 2, 4] as const;

/**
 * Speed, the transition in and delete for the selected clip; split hint
 * otherwise.
 */
export const ClipSection = () => {
  const store = useVideoEditorStore();
  const clips = useVideoEditor((state) => state.edit.clips);
  const selection = useVideoEditor((state) => state.selection);
  const state = store.getState();

  const index =
    selection?.kind === "clip"
      ? clips.findIndex((clip) => clip.id === selection.id)
      : -1;
  const clip = index >= 0 ? clips[index] : null;

  if (!clip) {
    return (
      <InspectorSection title="Clip">
        <p className="text-muted-foreground text-xs">
          Select a clip on the timeline to change its speed, add a transition or
          delete it. Press S to split at the playhead.
        </p>
        <Button
          className="w-full"
          onClick={() => {
            sounds.click();
            state.splitAtPlayhead();
          }}
          size="sm"
          variant="secondary"
        >
          <Scissors />
          Split at playhead
        </Button>
      </InspectorSection>
    );
  }

  const canDelete = clips.length > 1;

  return (
    <InspectorSection
      actions={
        <Button
          aria-label="Delete clip"
          disabled={!canDelete}
          onClick={() => {
            sounds.delete_();
            state.removeClip(clip.id);
          }}
          size="icon-xs"
          title={
            canDelete
              ? "Delete clip (Delete)"
              : "The last clip cannot be deleted"
          }
          variant="destructive"
        >
          <Trash2 />
        </Button>
      }
      title={`Clip ${index + 1}`}
    >
      <p className="text-muted-foreground text-xs">
        {formatTime(clip.sourceStart)} to {formatTime(clip.sourceEnd)} of the
        recording, {formatTime(clipOutputDuration(clip))} in the video.
      </p>
      <SliderField
        format={formatSpeed}
        historyLabel="Change speed"
        label="Speed"
        max={MAX_CLIP_SPEED}
        min={MIN_CLIP_SPEED}
        onChange={(speed) => state.setClipSpeed(clip.id, speed)}
        step={0.05}
        value={clip.speed}
      />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-muted-foreground text-xs">
          Speed presets
        </legend>
        <div className="flex gap-1">
          {SPEED_PRESETS.map((preset) => (
            <button
              aria-pressed={clip.speed === preset}
              className={cn(
                "h-7 flex-1 rounded-xl text-xs transition-colors",
                clip.speed === preset
                  ? "bg-foreground text-background"
                  : "bg-muted text-muted-foreground hover:text-foreground"
              )}
              key={preset}
              onClick={() => {
                sounds.click();
                state.setClipSpeed(clip.id, preset);
              }}
              type="button"
            >
              {formatSpeed(preset)}
            </button>
          ))}
        </div>
      </fieldset>
      {index > 0 ? <TransitionField clips={clips} index={index} /> : null}
    </InspectorSection>
  );
};
