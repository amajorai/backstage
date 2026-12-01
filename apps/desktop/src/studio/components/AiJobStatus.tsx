import { Button } from "@repo/ui/button";
import { Spinner } from "@repo/ui/spinner";
import { TriangleAlert, X } from "lucide-react";
import { cancelAiJob } from "@/studio/ai/actions";
import {
  type AiJobKind,
  useAiEditor,
  useAiEditorStore,
} from "@/studio/ai/ai-editor-store";

interface AiJobStatusProps {
  kind: AiJobKind;
}

/**
 * Progress of the section's job with a Stop button, or its last error. A
 * failed License Check reads as a plain sentence, never as a stack trace.
 */
export const AiJobStatus = ({ kind }: AiJobStatusProps) => {
  const ai = useAiEditorStore();
  const job = useAiEditor((state) =>
    state.job?.kind === kind ? state.job : null
  );
  const error = useAiEditor((state) =>
    state.error?.kind === kind ? state.error : null
  );

  if (job) {
    const percent =
      job.progress === null ? null : Math.round(job.progress * 100);
    return (
      <div className="flex items-center gap-2 text-muted-foreground text-xs">
        <Spinner className="size-3.5" />
        <output className="min-w-0 flex-1 truncate">
          {job.label}
          {percent === null ? "" : ` ${percent}%`}
        </output>
        <Button
          aria-label="Stop"
          onClick={() => cancelAiJob(ai)}
          size="icon-xs"
          variant="ghost"
        >
          <X />
        </Button>
      </div>
    );
  }
  if (error) {
    return (
      <p
        className="flex items-start gap-1.5 text-destructive text-xs"
        role="alert"
      >
        <TriangleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0" />
        <span>{error.message}</span>
      </p>
    );
  }
  return null;
};
