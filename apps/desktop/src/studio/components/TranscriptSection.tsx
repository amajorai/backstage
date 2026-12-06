import { Button } from "@repo/ui/button";
import { Captions, Scissors } from "lucide-react";
import {
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useMemo,
  useRef,
} from "react";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { cutWords, transcribe } from "@/studio/ai/actions";
import { useAiEditor, useAiEditorStore } from "@/studio/ai/ai-editor-store";
import { AI_TEXT_CLASS } from "@/studio/ai/ai-text-class";
import { speechTrackOf } from "@/studio/ai/audio-source";
import { liveAiContext } from "@/studio/ai/engines/live";
import { LOCAL_MODELS } from "@/studio/ai/model-catalog";
import { useModelManager } from "@/studio/ai/model-manager";
import {
  isWordKept,
  transcriptFor,
  wordIndexAtOutput,
  wordSeekTime,
  wordsInRanges,
} from "@/studio/ai/transcript";
import { AiJobStatus } from "@/studio/components/AiJobStatus";
import { InspectorSection } from "@/studio/components/InspectorSection";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";

const CURRENT_ATTRIBUTE = "data-current";

const selectionBounds = (
  selection: { anchor: number; focus: number } | null
): [number, number] | null =>
  selection
    ? [
        Math.min(selection.anchor, selection.focus),
        Math.max(selection.anchor, selection.focus),
      ]
    : null;

/**
 * The transcript of the speech track: "Transcribe" runs Parakeet on this PC. The
 * word under the playhead lights up, a click seeks, Shift+click selects a
 * range and Delete cuts the selected words from the video (one undo step).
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
  const selection = useAiEditor((state) => state.wordSelection);
  const fillers = useAiEditor((state) => state.fillers);
  const busy = useAiEditor((state) => state.job !== null);
  const modelStatus = useModelManager((state) => state.status.parakeet);
  const listRef = useRef<HTMLDivElement>(null);

  const transcript = transcriptFor(transcripts, track?.kind ?? null);
  const words = transcript?.words ?? null;
  const kept = useMemo(
    () => (words ? words.map((word) => isWordKept(word, clips)) : []),
    [words, clips]
  );
  const fillerWords = useMemo(
    () =>
      words && fillers ? wordsInRanges(words, fillers) : new Set<number>(),
    [words, fillers]
  );
  const bounds = selectionBounds(selection);

  // Whether the model is already on this PC decides the download note.
  useEffect(() => {
    useModelManager
      .getState()
      .refresh()
      .catch(() => undefined);
  }, []);

  // The word under the playhead, written to the DOM directly: the playhead
  // moves every frame and the list can hold thousands of words.
  useEffect(() => {
    if (!words) {
      return;
    }
    let current = -1;
    const mark = (outputMs: number, follow: boolean) => {
      const list = listRef.current;
      const index = wordIndexAtOutput(
        words,
        store.getState().edit.clips,
        outputMs
      );
      if (!list || index === current) {
        return;
      }
      list
        .querySelector(`[${CURRENT_ATTRIBUTE}]`)
        ?.removeAttribute(CURRENT_ATTRIBUTE);
      current = index;
      if (index < 0) {
        return;
      }
      const element = list.querySelector(`[data-index="${index}"]`);
      element?.setAttribute(CURRENT_ATTRIBUTE, "");
      if (follow && element instanceof HTMLElement) {
        element.scrollIntoView({ block: "nearest" });
      }
    };
    mark(store.getState().playheadMs, false);
    return store.subscribe((state, previous) => {
      if (
        state.playheadMs !== previous.playheadMs ||
        state.edit !== previous.edit
      ) {
        mark(state.playheadMs, state.playing);
      }
    });
  }, [store, words]);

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

  const onWordClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(words && target instanceof HTMLElement)) {
      return;
    }
    const index = Number(target.dataset.index);
    if (!Number.isInteger(index) || index < 0 || index >= words.length) {
      return;
    }
    const state = ai.getState();
    if (event.shiftKey && state.wordSelection) {
      ai.setState({
        wordSelection: { anchor: state.wordSelection.anchor, focus: index },
      });
      return;
    }
    ai.setState({ wordSelection: { anchor: index, focus: index } });
    const seek = wordSeekTime(words[index], store.getState().edit.clips);
    if (seek !== null) {
      store.getState().setPlaying(false);
      store.getState().setPlayhead(seek);
    }
  };

  const cutSelection = () => {
    if (!bounds) {
      return;
    }
    const result = cutWords(store, bounds[0], bounds[1]);
    ai.setState({ wordSelection: null });
    if (result.count > 0) {
      sounds.delete_();
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.key === "Delete" || event.key === "Backspace") && bounds) {
      // Ours, not the editor's "delete the selected clip".
      event.preventDefault();
      event.stopPropagation();
      cutSelection();
    } else if (event.key === "Escape" && selection) {
      event.preventDefault();
      ai.setState({ wordSelection: null });
    }
  };

  const needsDownload =
    modelStatus.state === "not-downloaded" || modelStatus.state === "unknown";

  return (
    <InspectorSection title="Transcript">
      <AiJobStatus kind="transcribe" />
      {words && words.length > 0 ? (
        <>
          <div
            aria-label="Transcript words. Click a word to jump to it, Shift+click to select, Delete to cut."
            aria-multiselectable="true"
            className={cn(
              AI_TEXT_CLASS,
              "max-h-72 overflow-y-auto rounded-xl bg-muted/50 p-3 text-[13px] leading-6 outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            )}
            onClick={onWordClick}
            onKeyDown={onKeyDown}
            ref={listRef}
            role="listbox"
            tabIndex={0}
          >
            {words.map((word, index) => {
              const selected =
                bounds !== null && index >= bounds[0] && index <= bounds[1];
              return (
                <span
                  aria-selected={selected}
                  className={cn(
                    AI_TEXT_CLASS,
                    "cursor-pointer rounded px-0.5 transition-colors hover:bg-foreground/10 data-[current]:bg-primary data-[current]:text-primary-foreground",
                    !kept[index] && "text-muted-foreground/60 line-through",
                    fillerWords.has(index) &&
                      "bg-amber-400/30 underline decoration-amber-500",
                    selected && "bg-primary/30"
                  )}
                  data-index={index}
                  key={`${word.start}-${index}`}
                  role="option"
                  tabIndex={-1}
                >
                  {word.text}{" "}
                </span>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <Button
              className="flex-1"
              disabled={!bounds || busy}
              onClick={cutSelection}
              size="sm"
              variant="secondary"
            >
              <Scissors />
              {bounds
                ? `Cut ${bounds[1] - bounds[0] + 1} ${bounds[1] === bounds[0] ? "word" : "words"}`
                : "Cut selected words"}
            </Button>
          </div>
          <p className="text-muted-foreground text-xs">
            {`${words.length} words by ${transcript?.model.name ?? "the model"}. Struck through words are cut from the video.`}
          </p>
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
