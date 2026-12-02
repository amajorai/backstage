import {
  JobQueuePanel,
  type JobRowText,
} from "@/components/shared/JobQueuePanel";
import {
  type QueueItem,
  useBackgroundRemovalQueue,
} from "@/stores/use-background-removal-queue";

function describeOperation(item: QueueItem): JobRowText {
  if (item.operation === "add-color-bg") {
    const color = item.color ? ` (${item.color})` : "";
    return { label: item.name, detail: `Add background${color}` };
  }
  const stage = item.status === "processing" ? item.stage : undefined;
  return { label: item.name, detail: stage || "Remove background" };
}

export function BackgroundRemovalQueue() {
  return (
    <JobQueuePanel
      describe={describeOperation}
      inlineDetail
      title="Processing Queue"
      useQueue={useBackgroundRemovalQueue}
    />
  );
}
