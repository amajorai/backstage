import {
  IconChevronDown,
  IconChevronUp,
  IconMessageCircleQuestion,
} from "@tabler/icons-react";

/** Keeps a 1-based question index inside 1..total. */
export function clampQuestionIndex(index: number, total: number): number {
  return Math.max(1, Math.min(index, total));
}

type QuestionHeaderProps = {
  /** 1-based index of the question shown, already clamped. */
  index: number;
  total: number;
  showNavigation: boolean;
  onPrevious: () => void;
  onNext: () => void;
};

const pagerButtonClass =
  "inline-flex size-5 items-center justify-center rounded-[4px] hover:bg-an-background-secondary disabled:opacity-40";

/** "Question" title row with optional up/down paging between questions. */
export function QuestionHeader({
  index,
  total,
  showNavigation,
  onPrevious,
  onNext,
}: QuestionHeaderProps) {
  return (
    <div className="flex h-7 items-center justify-between border-border border-b px-3 text-an-tool-color-muted text-xs">
      <div className="inline-flex items-center gap-1.5">
        <IconMessageCircleQuestion className="h-3.5 w-3.5" />
        Question
      </div>
      {showNavigation && (
        <div className="inline-flex items-center gap-1">
          <button
            aria-label="Previous question"
            className={pagerButtonClass}
            disabled={index <= 1}
            onClick={onPrevious}
            type="button"
          >
            <IconChevronUp className="h-3.5 w-3.5" />
          </button>
          <span>
            {index} of {total}
          </span>
          <button
            aria-label="Next question"
            className={pagerButtonClass}
            disabled={index >= total}
            onClick={onNext}
            type="button"
          >
            <IconChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
