import {
  memo,
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { cn } from "@/lib/utils";
import { AI_TEXT_CLASS } from "@/studio/ai/ai-text-class";
import { transcriptParagraphs } from "@/studio/ai/transcript-view";
import { MAX_WORD_FIX_LENGTH } from "@/studio/ai/word-edits";
import type { TranscriptInput } from "@/studio/components/use-transcript-input";
import type { TranscriptWord } from "@/studio/types";

interface WordListProps {
  listRef: RefObject<HTMLDivElement | null>;
  /** Words as the model heard them (times, and the text a fix replaces). */
  heard: readonly TranscriptWord[];
  /** Words with their corrected text. */
  shown: readonly TranscriptWord[];
  kept: readonly boolean[];
  fillers: ReadonlySet<number>;
  bounds: [number, number] | null;
  /** Word being corrected, or null. */
  editing: number | null;
  onCommitEdit: (index: number, text: string) => void;
  onCancelEdit: () => void;
  input: TranscriptInput;
}

/**
 * The words of the transcript, in paragraphs. Only the paragraphs whose
 * words, marks or selection changed render again, and paragraphs out of
 * view are skipped by the browser (`content-visibility`), so a selection
 * drag stays smooth in an hour-long transcript.
 */
export const TranscriptWordList = ({
  listRef,
  heard,
  shown,
  kept,
  fillers,
  bounds,
  editing,
  onCommitEdit,
  onCancelEdit,
  input,
}: WordListProps) => {
  const paragraphs = useMemo(() => transcriptParagraphs(shown), [shown]);
  return (
    <div
      aria-label="Transcript. Click a word to jump to it, drag or Shift+click to select. Delete cuts the selected words or brings cut words back, Enter corrects a word."
      aria-multiselectable="true"
      className={cn(
        AI_TEXT_CLASS,
        "max-h-72 select-none overflow-y-auto rounded-xl bg-muted/50 p-3 text-[13px] leading-6 outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      )}
      ref={listRef}
      role="listbox"
      tabIndex={0}
      {...input}
    >
      {paragraphs.map(([first, last]) => {
        const selectedFrom = bounds ? Math.max(bounds[0], first) : -1;
        const selectedTo = bounds ? Math.min(bounds[1], last) : -1;
        const hasSelection = selectedFrom <= selectedTo && selectedFrom >= 0;
        return (
          <Paragraph
            editing={
              editing !== null && editing >= first && editing <= last
                ? editing
                : null
            }
            fillers={fillers}
            first={first}
            heard={heard}
            kept={kept}
            key={`${first}-${last}`}
            last={last}
            onCancelEdit={onCancelEdit}
            onCommitEdit={onCommitEdit}
            selectedFrom={hasSelection ? selectedFrom : -1}
            selectedTo={hasSelection ? selectedTo : -1}
            shown={shown}
          />
        );
      })}
    </div>
  );
};

interface ParagraphProps {
  heard: readonly TranscriptWord[];
  shown: readonly TranscriptWord[];
  kept: readonly boolean[];
  fillers: ReadonlySet<number>;
  first: number;
  last: number;
  /** Selected part of this paragraph, -1 when none. */
  selectedFrom: number;
  selectedTo: number;
  editing: number | null;
  onCommitEdit: (index: number, text: string) => void;
  onCancelEdit: () => void;
}

const sameSlice = (
  a: readonly boolean[],
  b: readonly boolean[],
  first: number,
  last: number
): boolean => {
  if (a === b) {
    return true;
  }
  for (let index = first; index <= last; index++) {
    if (a[index] !== b[index]) {
      return false;
    }
  }
  return true;
};

const sameWords = (
  a: readonly TranscriptWord[],
  b: readonly TranscriptWord[],
  first: number,
  last: number
): boolean => {
  if (a === b) {
    return true;
  }
  for (let index = first; index <= last; index++) {
    if (a[index] !== b[index]) {
      return false;
    }
  }
  return true;
};

const paragraphUnchanged = (
  before: ParagraphProps,
  after: ParagraphProps
): boolean =>
  before.first === after.first &&
  before.last === after.last &&
  before.selectedFrom === after.selectedFrom &&
  before.selectedTo === after.selectedTo &&
  before.editing === after.editing &&
  before.fillers === after.fillers &&
  before.heard === after.heard &&
  before.onCommitEdit === after.onCommitEdit &&
  before.onCancelEdit === after.onCancelEdit &&
  sameWords(before.shown, after.shown, after.first, after.last) &&
  sameSlice(before.kept, after.kept, after.first, after.last);

const Paragraph = memo(
  ({
    heard,
    shown,
    kept,
    fillers,
    first,
    last,
    selectedFrom,
    selectedTo,
    editing,
    onCommitEdit,
    onCancelEdit,
  }: ParagraphProps) => {
    const spans: ReactNode[] = [];
    for (let index = first; index <= last; index++) {
      const word = shown[index];
      if (index === editing) {
        spans.push(
          <WordEditor
            initial={word.text}
            key={`edit-${index}`}
            onCancel={onCancelEdit}
            onCommit={(text) => onCommitEdit(index, text)}
          />
        );
        continue;
      }
      const selected = index >= selectedFrom && index <= selectedTo;
      const corrected = word.text !== heard[index]?.text;
      spans.push(
        <span
          aria-selected={selected}
          className={cn(
            "cursor-pointer rounded px-0.5 transition-colors hover:bg-foreground/10 data-[current]:bg-primary data-[current]:text-primary-foreground",
            !kept[index] && "text-muted-foreground/60 line-through",
            fillers.has(index) &&
              "bg-amber-400/30 underline decoration-amber-500",
            corrected &&
              "underline decoration-primary decoration-dotted underline-offset-4",
            selected && "bg-primary/30"
          )}
          data-index={index}
          key={index}
          role="option"
          tabIndex={-1}
          title={corrected ? `Heard as "${heard[index]?.text}"` : undefined}
        >
          {word.text}{" "}
        </span>
      );
    }
    return (
      <p className="mb-2 [contain-intrinsic-size:auto_96px] [content-visibility:auto] last:mb-0">
        {spans}
      </p>
    );
  },
  paragraphUnchanged
);
Paragraph.displayName = "TranscriptParagraph";

interface WordEditorProps {
  initial: string;
  onCommit: (text: string) => void;
  onCancel: () => void;
}

/** Inline field that corrects one word: Enter or leaving it saves, Escape cancels. */
const WordEditor = ({ initial, onCommit, onCancel }: WordEditorProps) => {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (save: boolean) => {
    if (done.current) {
      return;
    }
    done.current = true;
    if (save) {
      onCommit(ref.current?.value ?? initial);
    } else {
      onCancel();
    }
  };
  return (
    <input
      aria-label="Correct word"
      className={cn(
        AI_TEXT_CLASS,
        "mx-0.5 inline-block h-6 rounded border border-primary bg-background px-1 align-baseline text-[13px] outline-none"
      )}
      defaultValue={initial}
      maxLength={MAX_WORD_FIX_LENGTH}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          finish(true);
        } else if (event.key === "Escape") {
          event.preventDefault();
          // The list's Escape would also drop the selection.
          event.stopPropagation();
          finish(false);
        }
      }}
      ref={ref}
      size={Math.max(4, initial.length + 2)}
    />
  );
};
