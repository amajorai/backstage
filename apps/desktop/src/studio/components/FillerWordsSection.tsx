import { Button } from "@repo/ui/button";
import { MessageCircleOff, Scissors, X } from "lucide-react";
import { useMemo } from "react";
import * as sounds from "@/lib/sounds";
import {
  clearFillerMarks,
  cutFillers,
  findFillers,
  summarizeCut,
} from "@/studio/ai/actions";
import { useAiEditor, useAiEditorStore } from "@/studio/ai/ai-editor-store";
import { speechTrackOf } from "@/studio/ai/audio-source";
import { liveAiContext } from "@/studio/ai/engines/live";
import { LOCAL_MODELS } from "@/studio/ai/model-catalog";
import { useModelManager } from "@/studio/ai/model-manager";
import { AiJobStatus } from "@/studio/components/AiJobStatus";
import { InspectorSection } from "@/studio/components/InspectorSection";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";

/** Finds "um", "uh" and "hmm" with Uhm on this PC and cuts them. */
export const FillerWordsSection = () => {
  const store = useVideoEditorStore();
  const ai = useAiEditorStore();
  const hasSound = useVideoEditor(
    (state) => speechTrackOf(state.project.sources) !== null
  );
  const clips = useVideoEditor((state) => state.edit.clips);
  const fillers = useAiEditor((state) => state.fillers);
  const busy = useAiEditor((state) => state.job !== null);
  const uhmStatus = useModelManager((state) => state.status.uhm);

  // `clips` is a dependency on purpose: the count follows every edit.
  const summary = useMemo(
    () => (clips ? summarizeCut(store, fillers) : null),
    [store, fillers, clips]
  );

  if (!hasSound) {
    return null;
  }

  const find = () => {
    sounds.click();
    findFillers(store, ai, liveAiContext)
      .then(() => {
        sounds.success();
        useModelManager.getState().report("uhm", { state: "ready" });
      })
      .catch(() => undefined);
  };

  const cut = () => {
    if (cutFillers(store, ai).count > 0) {
      sounds.delete_();
    }
  };

  const needsDownload =
    uhmStatus.state === "not-downloaded" || uhmStatus.state === "unknown";

  return (
    <InspectorSection
      actions={
        fillers ? (
          <Button
            aria-label="Clear the filler word marks"
            onClick={() => clearFillerMarks(ai)}
            size="icon-xs"
            variant="ghost"
          >
            <X />
          </Button>
        ) : null
      }
      title="Filler words"
    >
      <AiJobStatus kind="fillers" />
      {summary && fillers ? (
        <div className="flex flex-col gap-2">
          <p className="text-muted-foreground text-xs tabular-nums">
            {summary.count === 0
              ? "No filler words found."
              : `${summary.count} found. Marked in amber on the timeline and in the transcript.`}
          </p>
          <Button
            className="w-full"
            disabled={busy || summary.count === 0}
            onClick={cut}
            size="sm"
          >
            <Scissors />
            {`Cut ${summary.count} filler ${summary.count === 1 ? "word" : "words"}`}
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
        <MessageCircleOff />
        {fillers ? "Find again" : "Find filler words"}
      </Button>
      <p className="text-muted-foreground text-xs">
        {needsDownload
          ? `Best on English speech. Downloads ${LOCAL_MODELS.uhm.name} first (24 MB). The editor pauses while it listens.`
          : "Best on English speech. The editor pauses while it listens."}
      </p>
    </InspectorSection>
  );
};
