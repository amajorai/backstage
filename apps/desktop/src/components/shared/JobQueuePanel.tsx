import { Button } from "@repo/ui/button";
import { ScrollArea } from "@repo/ui/scroll-area";
import { CheckCircle2, ChevronDown, Loader2, X, XCircle } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import type {
  JobItem,
  JobQueueSlice,
  JobStatus,
} from "@/stores/create-job-queue";

/** What a queue row shows for one item. */
export type JobRowText = {
  label: string;
  detail?: string;
  detailTone?: "muted" | "error";
};

type JobQueuePanelProps<Item extends JobItem> = {
  title: string;
  icon?: ReactNode;
  /** The queue store hook, for example useBackgroundRemovalQueue. */
  useQueue: <T>(selector: (state: JobQueueSlice<Item>) => T) => T;
  describe: (item: Item) => JobRowText;
  /**
   * Render the detail as an inline span on the panel's line height (taller
   * rows, long text wraps) instead of a truncated text-xs line. The
   * background removal queue has always looked this way.
   */
  inlineDetail?: boolean;
};

const statusIcons: Record<JobStatus, ReactNode> = {
  pending: (
    <div className="flex size-4 shrink-0 items-center justify-center rounded-full border-2 border-muted-foreground/30" />
  ),
  processing: <Loader2 className="size-4 shrink-0 animate-spin text-primary" />,
  done: <CheckCircle2 className="size-4 shrink-0 text-green-500" />,
  error: <XCircle className="size-4 shrink-0 text-destructive" />,
};

/** Stays mounted for a short fade after the queue empties; re-expands on new work. */
function usePanelVisibility(queue: JobItem[]) {
  const [isExpanded, setIsExpanded] = useState(true);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    if (queue.length > 0) {
      setIsVisible(true);
      if (queue.some((i) => i.status === "pending")) {
        setIsExpanded(true);
      }
      return;
    }
    const timer = setTimeout(() => setIsVisible(false), 300);
    return () => clearTimeout(timer);
  }, [queue]);

  return { isVisible, isExpanded, setIsExpanded };
}

function withClick(action: () => void) {
  return () => {
    sounds.click();
    action();
  };
}

/** Floating panel listing a job queue's items with their status. */
export function JobQueuePanel<Item extends JobItem>({
  title,
  icon,
  useQueue,
  describe,
  inlineDetail = false,
}: JobQueuePanelProps<Item>) {
  const queue = useQueue((s) => s.queue);
  const removeFromQueue = useQueue((s) => s.removeFromQueue);
  const clearCompleted = useQueue((s) => s.clearCompleted);
  const { isVisible, isExpanded, setIsExpanded } = usePanelVisibility(queue);

  if (!isVisible && queue.length === 0) {
    return null;
  }

  const pendingCount = queue.filter(
    (i) => i.status === "pending" || i.status === "processing"
  ).length;
  const hasFinished = queue.some(
    (i) => i.status === "done" || i.status === "error"
  );

  return (
    <div className="fixed right-4 bottom-20 z-50 flex w-80 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-xl transition-all">
      <div className="flex items-center justify-between border-b bg-muted/50 p-2">
        <div className="flex items-center gap-2">
          {icon}
          <span className="font-medium text-sm">{title}</span>
          <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary text-xs">
            {pendingCount} pending
          </span>
        </div>
        <div className="flex gap-1">
          {hasFinished && (
            <Button
              className="h-6 w-6"
              onClick={withClick(clearCompleted)}
              size="icon-sm"
              title="Clear finished"
              variant="ghost"
            >
              <X className="size-3" />
            </Button>
          )}
          <Button
            className="h-6 w-6"
            onClick={withClick(() => setIsExpanded(!isExpanded))}
            size="icon-sm"
            title={isExpanded ? "Collapse" : "Expand"}
            variant="ghost"
          >
            <ChevronDown
              className={cn(
                "size-4 transition-transform",
                !isExpanded && "rotate-180"
              )}
            />
          </Button>
        </div>
      </div>

      {isExpanded && (
        <ScrollArea className="max-h-60">
          <div className="flex flex-col gap-1 p-2">
            {queue.map((item) => {
              const text = describe(item);
              return (
                <div
                  className="group flex items-center justify-between gap-2 rounded-md p-2 transition-colors hover:bg-muted/50"
                  key={item.id}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    {statusIcons[item.status]}
                    <div className="min-w-0">
                      <span className="block truncate text-sm">
                        {text.label}
                      </span>
                      {text.detail && (
                        <span
                          className={cn(
                            "text-xs",
                            !inlineDetail && "block truncate",
                            text.detailTone === "error"
                              ? "text-destructive"
                              : "text-muted-foreground"
                          )}
                        >
                          {text.detail}
                        </span>
                      )}
                    </div>
                  </div>
                  {item.status !== "processing" && (
                    <Button
                      className="h-6 w-6 shrink-0 opacity-0 transition-opacity group-hover:opacity-100"
                      onClick={withClick(() => removeFromQueue(item.id))}
                      size="icon-sm"
                      variant="ghost"
                    >
                      <X className="size-3" />
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </ScrollArea>
      )}
    </div>
  );
}
