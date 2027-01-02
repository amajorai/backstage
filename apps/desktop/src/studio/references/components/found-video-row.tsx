// One video in the "Add links" window: picture, title, length, and what
// speaks against it.

import { Checkbox } from "@repo/ui/checkbox";
import { Globe } from "lucide-react";
import { type ReactNode, useId } from "react";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { formatRecordingDuration } from "@/studio/lib/recording-library";
import { ReferenceStill } from "@/studio/references/components/reference-still";
import type { FoundVideo } from "@/studio/references/links/look-up-links";
import { youtubePicture } from "@/studio/references/links/parse-links";

const PICTURE_WIDTH = 64;
const PICTURE_HEIGHT = 36;

const ALREADY_THERE = "In this collection already";
const LOOKING_UP = "Asking YouTube";
const OTHER_SITE =
  "Nothing can watch this site's videos from here. Add the link now and its file later.";

interface RowProps {
  picture: ReactNode;
  title: string;
  /** Under the title: the length, or why it is not added. */
  line: string | undefined;
  /** Without one the video has no box: the number decides. */
  onTick?: (ticked: boolean) => void;
  ticked: boolean;
  /** It cannot be added, so the box is off for good. */
  blocked: boolean;
}

const Row = ({ picture, title, line, onTick, ticked, blocked }: RowProps) => {
  const id = useId();
  const content = (
    <>
      {picture}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[13px]" title={title}>
          {title}
        </span>
        {line ? (
          <span className="text-muted-foreground text-xs tabular-nums">
            {line}
          </span>
        ) : null}
      </span>
    </>
  );
  const look = cn(
    "flex min-w-0 items-center gap-3 rounded-xl px-2 py-1.5",
    blocked && "opacity-60"
  );
  return (
    <li>
      {onTick ? (
        <label className={look} htmlFor={id}>
          <Checkbox
            checked={ticked && !blocked}
            disabled={blocked}
            id={id}
            onCheckedChange={(next) => {
              playClick();
              onTick(next === true);
            }}
          />
          {content}
        </label>
      ) : (
        <div className={look}>{content}</div>
      )}
    </li>
  );
};

const lineOf = (video: FoundVideo | undefined, present: boolean): string => {
  if (present) {
    return ALREADY_THERE;
  }
  if (!video) {
    return LOOKING_UP;
  }
  const length = video.durationMs
    ? formatRecordingDuration(video.durationMs)
    : null;
  return [length, video.problem ?? video.note]
    .filter((part) => part !== null && part !== undefined)
    .join(", ");
};

interface FoundVideoRowProps {
  videoId: string;
  /** Undefined while it is looked up. */
  video: FoundVideo | undefined;
  present: boolean;
  ticked: boolean;
  onTick?: (ticked: boolean) => void;
}

export const FoundVideoRow = ({
  videoId,
  video,
  present,
  ticked,
  onTick,
}: FoundVideoRowProps) => (
  <Row
    blocked={present || video?.problem !== undefined}
    line={lineOf(video, present)}
    onTick={onTick}
    picture={
      <ReferenceStill
        alt=""
        height={PICTURE_HEIGHT}
        name={undefined}
        picture={youtubePicture(videoId)}
        referenceId={videoId}
        width={PICTURE_WIDTH}
      />
    }
    ticked={ticked}
    title={video?.title ?? videoId}
  />
);

interface OtherLinkRowProps {
  title: string;
  present: boolean;
  ticked: boolean;
  onTick: (ticked: boolean) => void;
}

/** A link to another site than YouTube. */
export const OtherLinkRow = ({
  title,
  present,
  ticked,
  onTick,
}: OtherLinkRowProps) => (
  <Row
    blocked={present}
    line={present ? ALREADY_THERE : OTHER_SITE}
    onTick={onTick}
    picture={
      <span
        className="flex shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"
        style={{ width: PICTURE_WIDTH, height: PICTURE_HEIGHT }}
      >
        <Globe aria-hidden="true" className="size-4 opacity-60" />
      </span>
    }
    ticked={ticked}
    title={title}
  />
);
