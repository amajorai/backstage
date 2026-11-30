import { useState } from "react";
import {
  clampQuestionIndex,
  QuestionHeader,
} from "../question/question-header";
import { QuestionPrompt } from "../question/question-prompt";
import type { QuestionBarConfig } from "../types";
import { cn } from "../utils/cn";

/**
 * Pending question shown on top of the input box. Pages through its
 * questions (locally, or through the config's callbacks) and hides itself
 * once its question set is answered.
 */
export function QuestionBar({
  config,
  roundedTop,
}: {
  config: QuestionBarConfig | undefined;
  roundedTop: boolean;
}) {
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const [localIndex, setLocalIndex] = useState(1);
  if (!config || config.id === dismissedId) return null;

  const { questions } = config;
  const total = config.totalQuestions ?? (questions.length || 1);
  const pagesExternally = Boolean(
    config.onPreviousQuestion || config.onNextQuestion
  );
  const index = clampQuestionIndex(
    pagesExternally ? (config.questionIndex ?? 1) : localIndex,
    total
  );
  const activeQuestion = questions[index - 1];
  if (!activeQuestion) return null;

  const goPrevious = () => {
    if (index <= 1) return;
    if (config.onPreviousQuestion) config.onPreviousQuestion();
    else setLocalIndex((prev) => Math.max(1, prev - 1));
  };
  const goNext = () => {
    if (index >= total) return;
    if (config.onNextQuestion) config.onNextQuestion();
    else setLocalIndex((prev) => Math.min(total, prev + 1));
  };

  return (
    <div
      className={cn(
        "mx-auto w-full max-w-[calc(100%-24px)] border-border border-x border-t",
        roundedTop ? "rounded-t-an-input-border-radius" : null
      )}
    >
      <QuestionHeader
        index={index}
        onNext={goNext}
        onPrevious={goPrevious}
        showNavigation={total > 1}
        total={total}
      />
      <QuestionPrompt
        allowSkip={config.allowSkip}
        key={`${index}-${activeQuestion.title}`}
        onSkip={() => config.onSkip?.()}
        onSubmit={(answer) => {
          config.onSubmit(answer);
          setDismissedId(config.id);
        }}
        questionIndex={index}
        questions={questions}
        skipLabel={config.skipLabel}
        submitLabel={config.submitLabel}
        totalQuestions={total}
      />
    </div>
  );
}
