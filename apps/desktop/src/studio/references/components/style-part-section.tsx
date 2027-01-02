// One part of a style: switched on or off, what the videos showed, and its
// values behind a button.

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@repo/ui/collapsible";
import { Switch } from "@repo/ui/switch";
import { ChevronRight } from "lucide-react";
import { type ReactNode, useId } from "react";
import {
  click as playClick,
  switchOff as playSwitchOff,
  switchOn as playSwitchOn,
} from "@/lib/sounds";
import { formatRecordingDuration } from "@/studio/lib/recording-library";
import type { StyleEvidence } from "@/studio/presets/edit-style/types";
import { ReferenceStill } from "@/studio/references/components/reference-still";

const STILL_WIDTH = 64;
const STILL_HEIGHT = 36;

const EvidenceList = ({ evidence }: { evidence: readonly StyleEvidence[] }) => (
  <ul
    aria-label="Seen in"
    className="grid @2xl:grid-cols-2 grid-cols-1 gap-x-6 gap-y-2"
  >
    {evidence.map((note) => (
      <li
        className="flex min-w-0 items-center gap-2.5"
        key={`${note.referenceId}-${note.atMs}-${note.text}`}
      >
        {note.frame ? (
          <ReferenceStill
            alt=""
            height={STILL_HEIGHT}
            name={note.frame}
            referenceId={note.referenceId}
            width={STILL_WIDTH}
          />
        ) : null}
        <span className="min-w-0 text-[13px] text-muted-foreground">
          {note.text}
          {note.frame ? (
            <span className="tabular-nums">
              , at {formatRecordingDuration(note.atMs)}
            </span>
          ) : null}
        </span>
      </li>
    ))}
  </ul>
);

interface StylePartSectionProps {
  title: string;
  /** One line that sums the values up. */
  summary: string;
  on: boolean;
  evidence: readonly StyleEvidence[];
  locked: boolean;
  onToggle: (on: boolean) => void;
  /** Takes the part from another style, when there is one. */
  take: ReactNode;
  /** The fields for the values. */
  children: ReactNode;
}

export const StylePartSection = ({
  title,
  summary,
  on,
  evidence,
  locked,
  onToggle,
  take,
  children,
}: StylePartSectionProps) => {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3 py-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="font-medium text-[13px]" id={titleId}>
            {title}
          </h3>
          <p className="text-[13px] text-muted-foreground">{summary}</p>
        </div>
        <Switch
          aria-labelledby={titleId}
          checked={on}
          disabled={locked}
          onCheckedChange={(next) => {
            if (next) {
              playSwitchOn();
            } else {
              playSwitchOff();
            }
            onToggle(next);
          }}
          size="sm"
        />
      </div>
      {evidence.length > 0 ? <EvidenceList evidence={evidence} /> : null}
      {locked ? null : (
        <Collapsible className="flex flex-col" onOpenChange={() => playClick()}>
          <div className="-ml-1 flex flex-wrap items-center gap-x-2">
            <CollapsibleTrigger className="group/values flex h-7 w-fit items-center gap-1 rounded-lg pr-2 pl-1 text-[13px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30">
              <ChevronRight
                aria-hidden="true"
                className="size-3.5 shrink-0 transition-transform duration-200 group-data-[panel-open]/values:rotate-90 motion-reduce:transition-none"
              />
              Change the values
            </CollapsibleTrigger>
            {take}
          </div>
          <CollapsibleContent>
            <div className="grid @2xl:grid-cols-2 grid-cols-1 items-start gap-x-10 gap-y-3 pt-2">
              {children}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}
    </section>
  );
};
