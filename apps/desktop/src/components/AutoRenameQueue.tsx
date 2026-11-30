import { Sparkles } from "lucide-react";
import {
  JobQueuePanel,
  type JobRowText,
} from "@/components/shared/JobQueuePanel";
import {
  type AutoRenameItem,
  useAutoRenameQueue,
} from "@/stores/use-auto-rename-queue";

function describeRename(item: AutoRenameItem): JobRowText {
  const label = item.result ?? item.name;
  if (item.status === "done" && item.result) {
    return { label, detail: `was: ${item.name}` };
  }
  if (item.status === "error") {
    return { label, detail: item.error, detailTone: "error" };
  }
  return { label };
}

export function AutoRenameQueue() {
  return (
    <JobQueuePanel
      describe={describeRename}
      icon={<Sparkles className="size-3.5 text-primary" />}
      title="Auto Rename"
      useQueue={useAutoRenameQueue}
    />
  );
}
