import { Button } from "@repo/ui/button";
import { AudioLines, Scissors, X } from "lucide-react";
import { useMemo } from "react";
import * as sounds from "@/lib/sounds";
import {
  clearSilencePreview,
  cutSilences,
  findSilences,
  summarizeCut,
  updateSilenceSettings,
} from "@/studio/ai/actions";
import { useAiEditor, useAiEditorStore } from "@/studio/ai/ai-editor-store";
import { speechTrackOf } from "@/studio/ai/audio-source";
import { liveAiContext } from "@/studio/ai/engines/live";
import {
  MAX_SILENCE_LENGTH_MS,
  MAX_SILENCE_PADDING_MS,
  MIN_SILENCE_LENGTH_MS,
} from "@/studio/ai/vad-segments";
import { AiJobStatus } from "@/studio/components/AiJobStatus";
import { InspectorSection } from "@/studio/components/InspectorSection";
import { SliderField } from "@/studio/components/SliderField";
import { formatPercent } from "@/studio/lib/format";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";

const formatSeconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

/** Finds pauses with Silero VAD (built in, offline) and cuts them. */
export const SilencesSection = () => {
  const store = useVideoEditorStore();
  const ai = useAiEditorStore();
  const hasSound = useVideoEditor(
    (state) => speechTrackOf(state.project.sources) !== null
  );
  const clips = useVideoEditor((state) => state.edit.clips);
  const settings = useAiEditor((state) => state.silenceSettings);
  const silences = useAiEditor((state) => state.silences);
  const busy = useAiEditor((state) => state.job !== null);

  // `clips` is a dependency on purpose: the count follows every edit.
  const summary = useMemo(
    () => (clips ? summarizeCut(store, silences) : null),
    [store, silences, clips]
  );

  if (!hasSound) {
    return (
      <InspectorSection title="Silences">
        <p className="text-muted-foreground text-xs">
          This recording has no sound to listen to.
        </p>
      </InspectorSection>
    );
  }

  const find = () => {
    sounds.click();
    findSilences(store, ai, liveAiContext)
      .then(() => sounds.success())
      .catch(() => undefined);
  };

  const cut = () => {
    const result = cutSilences(store, ai);
    if (result.count > 0) {
      sounds.delete_();
    }
  };

  return (
    <InspectorSection
      actions={
        silences ? (
          <Button
            aria-label="Clear the silence preview"
            onClick={() => clearSilencePreview(ai)}
            size="icon-xs"
            variant="ghost"
          >
            <X />
          </Button>
        ) : null
      }
      title="Silences"
    >
      <SliderField
        format={formatSeconds}
        historyLabel="Silence length"
        label="Shortest pause to cut"
        max={MAX_SILENCE_LENGTH_MS}
        min={MIN_SILENCE_LENGTH_MS}
        onChange={(minSilenceMs) => updateSilenceSettings(ai, { minSilenceMs })}
        step={50}
        value={settings.minSilenceMs}
      />
      <SliderField
        format={formatSeconds}
        historyLabel="Silence padding"
        label="Keep around speech"
        max={MAX_SILENCE_PADDING_MS}
        min={0}
        onChange={(paddingMs) => updateSilenceSettings(ai, { paddingMs })}
        step={10}
        value={settings.paddingMs}
      />
      <SliderField
        format={formatPercent}
        historyLabel="Speech sensitivity"
        label="Speech sensitivity"
        max={1}
        min={0}
        onChange={(sensitivity) => updateSilenceSettings(ai, { sensitivity })}
        step={0.01}
        value={settings.sensitivity}
      />
      <AiJobStatus kind="silences" />
      {summary && silences ? (
        <div className="flex flex-col gap-2">
          <p className="text-muted-foreground text-xs tabular-nums">
            {summary.count === 0
              ? "No pauses long enough to cut."
              : `${summary.count} ${summary.count === 1 ? "silence" : "silences"}, ${formatSeconds(summary.removedMs)} in all. Shown in red on the timeline.`}
          </p>
          <Button
            className="w-full"
            disabled={busy || summary.count === 0}
            onClick={cut}
            size="sm"
          >
            <Scissors />
            {`Cut ${summary.count} ${summary.count === 1 ? "silence" : "silences"}`}
          </Button>
        </div>
      ) : null}
      <Button
        className="w-full"
        disabled={busy}
        onClick={find}
        size="sm"
        variant="secondary"
      >
        <AudioLines />
        {silences ? "Find again" : "Find silences"}
      </Button>
    </InspectorSection>
  );
};
