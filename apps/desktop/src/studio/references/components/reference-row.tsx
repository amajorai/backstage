// One video of a collection: where it stands, and once it was read, what
// was found in it.

import { ChevronRight, RotateCcw, Square, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { runPresetTask } from "@/components/presets/run-preset-task";
import { TooltipButton } from "@/components/shared/TooltipButton";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { formatRecordingDuration } from "@/studio/lib/recording-library";
import { FindingsList } from "@/studio/references/components/findings-list";
import { ProgressLine } from "@/studio/references/components/progress-line";
import { ReferenceStill } from "@/studio/references/components/reference-still";
import { useReadingStore } from "@/studio/references/reading-store";
import {
  canRetry,
  retryReference,
  stopReference,
} from "@/studio/references/reference-actions";
import type { VideoReference } from "@/studio/references/types";

const POSTER_WIDTH = 80;
const POSTER_HEIGHT = 45;

interface Standing {
  text: string;
  /** Set while something is going on. */
  fraction: number | null;
}

const percent = (fraction: number): string => `${Math.round(fraction * 100)}%`;

const standingOf = (
  reference: VideoReference,
  reading: number | null,
  copying: number | null
): Standing => {
  if (copying !== null) {
    return { text: `Copying, ${percent(copying)}`, fraction: copying };
  }
  if (reading !== null) {
    return { text: `Reading, ${percent(reading)}`, fraction: reading };
  }
  if (reference.status === "failed") {
    return {
      text: reference.problem ?? "This video could not be read.",
      fraction: null,
    };
  }
  if (reference.status === "ready") {
    return {
      text: formatRecordingDuration(reference.durationMs ?? 0),
      fraction: null,
    };
  }
  return { text: "Waiting to be read", fraction: null };
};

interface ReferenceRowProps {
  collectionId: string;
  reference: VideoReference;
  locked: boolean;
  onRemove: () => void;
}

export const ReferenceRow = ({
  collectionId,
  reference,
  locked,
  onRemove,
}: ReferenceRowProps) => {
  const { id, title, status, measurement } = reference;
  const reading = useReadingStore((state) =>
    state.reading?.referenceId === id ? state.reading.fraction : null
  );
  const copying = useReadingStore((state) => state.copying[id] ?? null);
  const [open, setOpen] = useState(false);
  const findingsId = useId();
  const standing = standingOf(reference, reading, copying);
  const failed = status === "failed" && copying === null;
  const underway =
    copying !== null || status === "waiting" || status === "reading";

  const words = (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="truncate font-medium text-[13px]" title={title}>
        {title}
      </span>
      <span
        className={cn(
          "text-xs tabular-nums",
          failed ? "text-destructive" : "text-muted-foreground"
        )}
      >
        {standing.text}
      </span>
      {standing.fraction === null ? null : (
        <ProgressLine fraction={standing.fraction} label={title} />
      )}
    </span>
  );

  const poster = (
    <ReferenceStill
      alt=""
      height={POSTER_HEIGHT}
      name={reference.poster}
      referenceId={id}
      width={POSTER_WIDTH}
    />
  );

  return (
    <li className="flex flex-col">
      <div className="flex items-center gap-1 rounded-xl transition-colors hover:bg-foreground/[0.04]">
        {measurement ? (
          <button
            aria-controls={findingsId}
            aria-expanded={open}
            className="group/reference flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-1.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
            onClick={() => {
              playClick();
              setOpen(!open);
            }}
            title={open ? "Hide what was found" : "Show what was found"}
            type="button"
          >
            <ChevronRight
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-foreground transition-transform group-aria-expanded/reference:rotate-90 motion-reduce:transition-none"
            />
            {poster}
            {words}
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3 py-1.5 pr-2 pl-9">
            {poster}
            {words}
          </div>
        )}
        {underway ? (
          <TooltipButton
            aria-label={`Stop "${title}"`}
            disabled={locked}
            onClick={() => {
              runPresetTask(
                () => stopReference(collectionId, id),
                "The video could not be stopped"
              ).catch(() => undefined);
            }}
            size="icon-sm"
            tooltip={copying === null ? "Stop" : "Cancel copying"}
            variant="ghost"
          >
            <Square />
          </TooltipButton>
        ) : null}
        {canRetry(reference) ? (
          <TooltipButton
            aria-label={`Read "${title}" again`}
            disabled={locked}
            onClick={() => {
              runPresetTask(
                () => retryReference(collectionId, id),
                "The video could not be read again"
              ).catch(() => undefined);
            }}
            size="icon-sm"
            tooltip="Try again"
            variant="ghost"
          >
            <RotateCcw />
          </TooltipButton>
        ) : null}
        <TooltipButton
          aria-label={`Remove "${title}"`}
          className="mr-1"
          disabled={locked}
          onClick={onRemove}
          size="icon-sm"
          tooltip="Remove"
          variant="ghost"
        >
          <Trash2 />
        </TooltipButton>
      </div>
      {measurement && open ? (
        <div className="pt-2 pr-2 pb-4 pl-9" id={findingsId}>
          <FindingsList measurement={measurement} referenceId={id} />
        </div>
      ) : null}
    </li>
  );
};
