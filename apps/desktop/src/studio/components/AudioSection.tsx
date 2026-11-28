import { InspectorSection } from "@/studio/components/InspectorSection";
import { SliderField } from "@/studio/components/SliderField";
import { SwitchField } from "@/studio/components/SwitchField";
import { formatPercent } from "@/studio/lib/format";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";

/** Gains go up to 200% for the export; the preview plays at most 100%. */
const MAX_GAIN = 2;

export const AudioSection = () => {
  const store = useVideoEditorStore();
  const audio = useVideoEditor((state) => state.edit.audio);
  const hasMicrophone = useVideoEditor(
    (state) => state.project.sources.microphone !== undefined
  );
  const hasSystemAudio = useVideoEditor(
    (state) =>
      state.project.sources.systemAudio !== undefined ||
      state.project.sources.display.hasAudio === true
  );
  const update = store.getState().updateAudio;

  if (!(hasMicrophone || hasSystemAudio)) {
    return (
      <InspectorSection title="Audio">
        <p className="text-[11px] text-muted-foreground">
          This recording has no sound.
        </p>
      </InspectorSection>
    );
  }

  return (
    <InspectorSection title="Audio">
      <SwitchField
        checked={audio.muted}
        description="Also silences the export."
        label="Mute all"
        onChange={(muted) => update({ muted }, muted ? "Mute" : "Unmute")}
      />
      {hasMicrophone && (
        <SliderField
          disabled={audio.muted}
          format={formatPercent}
          historyLabel="Microphone volume"
          label="Microphone"
          max={MAX_GAIN}
          min={0}
          onChange={(microphoneGain) =>
            update({ microphoneGain }, "Microphone volume")
          }
          step={0.01}
          value={audio.microphoneGain}
        />
      )}
      {hasSystemAudio && (
        <SliderField
          disabled={audio.muted}
          format={formatPercent}
          historyLabel="System audio volume"
          label="System audio"
          max={MAX_GAIN}
          min={0}
          onChange={(systemGain) =>
            update({ systemGain }, "System audio volume")
          }
          step={0.01}
          value={audio.systemGain}
        />
      )}
      <p className="text-[11px] text-muted-foreground">
        Above 100% is applied in the export; the preview plays at most 100%.
      </p>
    </InspectorSection>
  );
};
