// What was found in one video: plain words, the colours, and the stills the
// finding comes from with their time in the video.

import { formatRecordingDuration } from "@/studio/lib/recording-library";
import { ReferenceStill } from "@/studio/references/components/reference-still";
import { describeFindings, joinWords } from "@/studio/references/findings";
import type { Moment, ReferenceMeasurement } from "@/studio/references/types";

const STILL_WIDTH = 112;
const STILL_HEIGHT = 63;

interface MomentStillsProps {
  referenceId: string;
  moments: readonly Moment[];
}

const MomentStills = ({ referenceId, moments }: MomentStillsProps) => (
  <ul className="scrollbar-none flex gap-2 overflow-x-auto p-px">
    {moments.map((moment) => {
      const time = formatRecordingDuration(moment.atMs);
      return (
        <li
          className="relative shrink-0"
          key={`${moment.atMs}-${moment.frame ?? ""}`}
        >
          {moment.frame ? (
            <>
              <ReferenceStill
                alt={`The video at ${time}`}
                height={STILL_HEIGHT}
                name={moment.frame}
                referenceId={referenceId}
                width={STILL_WIDTH}
              />
              <span
                aria-hidden="true"
                className="absolute right-1 bottom-1 rounded bg-black/60 px-1 text-[11px] text-white tabular-nums"
              >
                {time}
              </span>
            </>
          ) : (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground tabular-nums">
              At {time}
            </span>
          )}
        </li>
      );
    })}
  </ul>
);

interface FindingsListProps {
  referenceId: string;
  measurement: ReferenceMeasurement;
}

export const FindingsList = ({
  referenceId,
  measurement,
}: FindingsListProps) => {
  const { rows, missing } = describeFindings(measurement);
  return (
    <div className="flex flex-col gap-4">
      {rows.length > 0 ? (
        <dl className="flex flex-col gap-4">
          {rows.map((finding) => (
            <div className="flex flex-col gap-1.5" key={finding.key}>
              <dt className="flex flex-wrap items-baseline gap-x-2 font-medium text-[13px]">
                {finding.title}
                <span className="font-normal text-muted-foreground text-xs">
                  {finding.sureness}
                </span>
              </dt>
              <dd className="flex flex-col gap-2">
                <ul className="flex flex-col gap-0.5 text-[13px] text-muted-foreground">
                  {finding.lines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                {finding.colours.length > 0 ? (
                  <ul
                    aria-label={`Colours: ${finding.title}`}
                    className="flex flex-wrap gap-x-3 gap-y-1"
                  >
                    {finding.colours.map((colour) => (
                      <li
                        className="flex items-center gap-1.5 text-muted-foreground text-xs"
                        key={colour}
                      >
                        <span
                          aria-hidden="true"
                          className="size-3.5 rounded border border-foreground/15"
                          style={{ backgroundColor: colour }}
                        />
                        {colour}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {finding.moments.length > 0 ? (
                  <MomentStills
                    moments={finding.moments}
                    referenceId={referenceId}
                  />
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {missing.length > 0 ? (
        <p className="text-muted-foreground text-xs">
          Not found in this video: {joinWords(missing)}.
        </p>
      ) : null}
    </div>
  );
};
