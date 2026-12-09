import { Button } from "@repo/ui/button";
import { Captions } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as sounds from "@/lib/sounds";
import { transcribe } from "@/studio/ai/actions";
import { useAiEditor, useAiEditorStore } from "@/studio/ai/ai-editor-store";
import { speechTrackOf } from "@/studio/ai/audio-source";
import { liveAiContext } from "@/studio/ai/engines/live";
import { LOCAL_MODELS } from "@/studio/ai/model-catalog";
import { useModelManager } from "@/studio/ai/model-manager";
import { transcriptFor, wordsInRanges } from "@/studio/ai/transcript";
import { selectionBounds } from "@/studio/ai/transcript-view";
import { correctedWords } from "@/studio/ai/word-edits";
import { keptWordFlags } from "@/studio/ai/word-timing";
import { AiJobStatus } from "@/studio/components/AiJobStatus";
import { InspectorSection } from "@/studio/components/InspectorSection";
import { TranscriptEditBar } from "@/studio/components/transcript-edit-bar";
import { TranscriptWordList } from "@/studio/components/transcript-word-list";
import { useCurrentWord } from "@/studio/components/use-current-word";
import { useTranscriptCommands } from "@/studio/components/use-transcript-commands";
import { useTranscriptInput } from "@/studio/components/use-transcript-input";
import { isRecordingFootage } from "@/studio/lib/editing/media";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";
import type { TranscriptWord } from "@/studio/types";

const NO_WORDS: readonly TranscriptWord[] = [];

/**
 * The transcript of the speech track: "Transcribe" runs Parakeet on this PC.
 * The video is edited through the text: select words (click, drag,
 * Shift+click, keys) and cut them, keep only them, or bring cut words back;
 * correct a word and the captions say it. The word under the playhead
 * lights up and a click seeks to it.
 */
export const TranscriptSection = () => {
  const store = useVideoEditorStore();
  const ai = useAiEditorStore();
  // The selector returns the stored object: `speechTrackOf` builds a new one
  // on every call, which a store selector must never return.
  const sources = useVideoEditor((state) => state.project.sources);
  const track = useMemo(() => speechTrackOf(sources), [sources]);
  const transcripts = useVideoEditor((state) => state.project.transcripts);
  const clips = useVideoEditor((state) => state.edit.clips);
  const fixes = useVideoEditor((state) => state.edit.captions.wordFixes);
  const selection = useAiEditor((state) => state.wordSelection);
  const fillers = useAiEditor((state) => state.fillers);
  const busy = useAiEditor((state) => state.job !== null);
  const modelStatus = useModelManager((state) => state.status.parakeet);
  const listRef = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<number | null>(null);

  const transcript = transcriptFor(transcripts, track?.kind ?? null);
  const words = transcript?.words ?? null;
  const shown = useMemo(
    () => (words ? correctedWords(words, fixes) : NO_WORDS),
    [words, fixes]
  );
  const kept = useMemo(
    () => (words ? keptWordFlags(words, clips) : []),
    [words, clips]
  );
  const fillerWords = useMemo(
    () =>
      words && fillers ? wordsInRanges(words, fillers) : new Set<number>(),
    [words, fillers]
  );
  const soundDetached = useMemo(
    () => clips.some((clip) => isRecordingFootage(clip) && clip.audioDetached),
    [clips]
  );
  const bounds = selectionBounds(selection);
  const commands = useTranscriptCommands(store, ai, words, kept);

  const startEdit = useCallback(
    (index: number) => {
      if (words && index >= 0 && index < words.length) {
        ai.setState({ wordSelection: { anchor: index, focus: index } });
        setEditing(index);
      }
    },
    [ai, words]
  );
  const stopEdit = useCallback(() => {
    setEditing(null);
    listRef.current?.focus({ preventScroll: true });
  }, []);
  const commitEdit = useCallback(
    (index: number, text: string) => {
      commands.correct(index, text);
      stopEdit();
    },
    [commands, stopEdit]
  );
  const input = useTranscriptInput(
    listRef,
    ai,
    words?.length ?? 0,
    commands,
    startEdit
  );
  useCurrentWord(listRef, store, words);

  // Whether the model is already on this PC decides the download note.
  useEffect(() => {
    useModelManager
      .getState()
      .refresh()
      .catch(() => undefined);
  }, []);

  // A new transcript has other words: an open correction no longer applies.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the words change.
  useEffect(() => {
    setEditing(null);
  }, [words]);

  if (!track) {
    return (
      <InspectorSection title="Transcript">
        <p className="text-muted-foreground text-xs">
          This recording has no sound to transcribe.
        </p>
      </InspectorSection>
    );
  }

  const run = () => {
    sounds.click();
    transcribe(store, ai, liveAiContext)
      .then(() => {
        sounds.success();
        useModelManager.getState().report("parakeet", { state: "ready" });
      })
      // The section shows the error itself.
      .catch(() => undefined);
  };

  const needsDownload =
    modelStatus.state === "not-downloaded" || modelStatus.state === "unknown";
  const cutCount = kept.filter((value) => !value).length;

  return (
    <InspectorSection title="Transcript">
      <AiJobStatus kind="transcribe" />
      {words && words.length > 0 ? (
        <>
          <TranscriptWordList
            bounds={bounds}
            editing={editing}
            fillers={fillerWords}
            heard={words}
            input={input}
            kept={kept}
            listRef={listRef}
            onCancelEdit={stopEdit}
            onCommitEdit={commitEdit}
            shown={shown}
          />
          <TranscriptEditBar
            bounds={bounds}
            busy={busy}
            commands={commands}
            kept={kept}
            onEdit={startEdit}
          />
          <p className="text-muted-foreground text-xs">
            {`${words.length} words by ${transcript?.model.name ?? "the model"}, ${cutCount} cut. Struck through words are cut from the video: select them and Restore (or Delete) to bring them back. Double-click a word to correct it.`}
          </p>
          {soundDetached ? (
            <p className="text-muted-foreground text-xs">
              The sound of some clips is on an audio track. Cuts made here
              change the picture only; cut the audio track to match.
            </p>
          ) : null}
        </>
      ) : null}
      {words && words.length === 0 ? (
        <p className="text-muted-foreground text-xs">No speech was heard.</p>
      ) : null}
      <Button
        className="w-full"
        disabled={busy}
        onClick={run}
        size="sm"
        variant={words ? "outline" : "default"}
      >
        <Captions />
        {words ? "Transcribe again" : "Transcribe"}
      </Button>
      <p className="text-muted-foreground text-xs">
        {needsDownload
          ? `Runs on this PC. The first time downloads the model (${LOCAL_MODELS.parakeet.sizeLabel}). Audio never leaves the PC.`
          : "Runs on this PC. Audio never leaves the PC."}
      </p>
    </InspectorSection>
  );
};
