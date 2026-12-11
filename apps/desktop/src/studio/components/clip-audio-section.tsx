// The sound of one clip, selected on the recording's audio lane: volume,
// mute and fades. Changing it never touches the picture or the clip's
// length; the audio lane's lock blocks it.

import { InspectorSection } from "@/studio/components/InspectorSection";
import { SliderField } from "@/studio/components/SliderField";
import { SwitchField } from "@/studio/components/SwitchField";
import { formatPercent, formatTime } from "@/studio/lib/format";
import { clipOutputDuration } from "@/studio/lib/timeline";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";
import { MAX_VOLUME } from "@/studio/types";

const formatSeconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** Volume, mute and fades of the clip whose sound is selected. */
export const ClipAudioSection = () => {
  const store = useVideoEditorStore();
  const clips = useVideoEditor((state) => state.edit.clips);
  const selection = useVideoEditor((state) => state.selection);
  const locked = useVideoEditor((state) =>
    Boolean(state.edit.mainTrack?.audioLocked)
  );

  const index =
    selection?.kind === "audio"
      ? clips.findIndex((clip) => clip.id === selection.id)
      : -1;
  const clip = index >= 0 ? clips[index] : null;
  if (!clip) {
    return null;
  }
  const update = store.getState().updateClipAudio;
  const duration = clipOutputDuration(clip);
  const fadeMax = Math.max(0, Math.floor(duration / 2));
  const fadeIn = Math.min(clip.fadeInMs ?? 0, fadeMax);
  const fadeOut = Math.min(clip.fadeOutMs ?? 0, fadeMax);
  const muted = Boolean(clip.muted);

  return (
    <InspectorSection title={`Clip ${index + 1} sound`}>
      <p className="text-muted-foreground text-xs">
        {locked
          ? "The audio lane is locked: unlock it to change this sound."
          : `The sound of clip ${index + 1}, ${formatTime(duration)} long. Changes here leave the picture alone.`}
      </p>
      <fieldset
        className="flex min-w-0 flex-col gap-4"
        data-clip-audio={clip.id}
        disabled={locked}
      >
        <SwitchField
          checked={muted}
          disabled={locked}
          label="Mute"
          onChange={(next) =>
            update(clip.id, { muted: next }, next ? "Mute clip" : "Unmute clip")
          }
        />
        <SliderField
          disabled={locked || muted}
          format={formatPercent}
          historyLabel="Clip volume"
          label="Volume"
          max={MAX_VOLUME}
          min={0}
          onChange={(volume) => update(clip.id, { volume }, "Clip volume")}
          step={0.05}
          value={clip.volume ?? 1}
        />
        {fadeMax > 0 ? (
          <>
            <SliderField
              disabled={locked}
              format={formatSeconds}
              historyLabel="Clip fade in"
              label="Fade in"
              max={fadeMax}
              min={0}
              onChange={(fadeInMs) =>
                update(clip.id, { fadeInMs }, "Clip fade in")
              }
              step={50}
              value={fadeIn}
            />
            <SliderField
              disabled={locked}
              format={formatSeconds}
              historyLabel="Clip fade out"
              label="Fade out"
              max={fadeMax}
              min={0}
              onChange={(fadeOutMs) =>
                update(clip.id, { fadeOutMs }, "Clip fade out")
              }
              step={50}
              value={fadeOut}
            />
          </>
        ) : null}
      </fieldset>
    </InspectorSection>
  );
};
