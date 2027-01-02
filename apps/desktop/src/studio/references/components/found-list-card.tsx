// A playlist or channel in the "Add links" window: which of its videos, and
// how many.

import { Button } from "@repo/ui/button";
import { Input } from "@repo/ui/input";
import { ListVideo, Loader2, Settings, TvMinimalPlay } from "lucide-react";
import { useId, useState } from "react";
import { FilterChip } from "@/components/shared/FilterChip";
import { countLabel } from "@/lib/count-label";
import { click as playClick } from "@/lib/sounds";
import { openSettings } from "@/stores/use-settings-dialog-store";
import { FoundVideoRow } from "@/studio/references/components/found-video-row";
import type { ListResult } from "@/studio/references/components/use-found-links";
import {
  type ListLink,
  MAX_FROM_LIST,
} from "@/studio/references/links/look-up-links";
import {
  type ListChoice,
  type ListMode,
  listCount,
  videosOfChoice,
} from "@/studio/references/links/pick-links";

const modesOf = (link: ListLink): { mode: ListMode; label: string }[] => [
  {
    mode: "newest",
    label: link.kind === "channel" ? "Newest" : "From the top",
  },
  { mode: "most-watched", label: "Most watched" },
  { mode: "by-hand", label: "By hand" },
];

/** What a list is called until YouTube has told its name. */
const nameOf = (link: ListLink): string =>
  link.kind === "channel" ? `Channel ${link.channel.value}` : "Playlist";

interface CountFieldProps {
  count: number;
  onChange: (count: number) => void;
}

/** The field may be empty while typing; the number counts when it is one. */
const CountField = ({ count, onChange }: CountFieldProps) => {
  const id = useId();
  const [draft, setDraft] = useState(String(count));
  return (
    <span className="flex items-center gap-2 text-[13px]">
      <label className="text-muted-foreground" htmlFor={id}>
        How many
      </label>
      <Input
        className="h-8 w-16 text-center tabular-nums"
        id={id}
        inputMode="numeric"
        max={MAX_FROM_LIST}
        min={1}
        onBlur={() => setDraft(String(count))}
        onChange={({ target: { value } }) => {
          setDraft(value);
          if (value.trim()) {
            onChange(listCount(Number(value)));
          }
        }}
        type="number"
        value={draft}
      />
    </span>
  );
};

interface FoundListCardProps {
  link: ListLink;
  /** Undefined while it is looked up. */
  result: ListResult | undefined;
  choice: ListChoice;
  isPresent: (videoId: string) => boolean;
  onChoose: (choice: ListChoice) => void;
  onRetry: () => void;
}

export const FoundListCard = ({
  link,
  result,
  choice,
  isPresent,
  onChoose,
  onRetry,
}: FoundListCardProps) => {
  const list = result?.list;
  const error = result?.error;
  const title = list?.title ?? nameOf(link);
  const byHand = choice.mode === "by-hand";
  const Icon = link.kind === "channel" ? TvMinimalPlay : ListVideo;
  const shown = list && (byHand ? list.videos : videosOfChoice(list, choice));

  return (
    <section
      aria-label={title}
      className="flex flex-col gap-2 rounded-2xl border border-border p-3"
    >
      <header className="flex items-center gap-2">
        <Icon
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
        <h3 className="truncate font-medium text-[13px]" title={title}>
          {title}
        </h3>
        {result ? null : (
          <Loader2
            aria-label="Asking YouTube"
            className="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"
          />
        )}
      </header>
      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 flex-1 basis-52 text-[13px] text-muted-foreground">
            {error.message}
          </p>
          {error.needsKey ? (
            <Button
              onClick={() => {
                playClick();
                openSettings("youtube");
              }}
              size="sm"
              variant="secondary"
            >
              <Settings />
              Set up the YouTube key
            </Button>
          ) : (
            <Button
              onClick={() => {
                playClick();
                onRetry();
              }}
              size="sm"
              variant="secondary"
            >
              Try again
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <fieldset className="flex flex-wrap gap-1">
            <legend className="sr-only">Which videos</legend>
            {modesOf(link).map(({ mode, label }) => (
              <FilterChip
                active={choice.mode === mode}
                key={mode}
                onClick={() => onChoose({ ...choice, mode })}
              >
                {label}
              </FilterChip>
            ))}
          </fieldset>
          {byHand ? (
            <span className="text-[13px] text-muted-foreground tabular-nums">
              {countLabel(choice.picked.length, "video")} chosen
            </span>
          ) : (
            <CountField
              count={choice.count}
              onChange={(count) => onChoose({ ...choice, count })}
            />
          )}
        </div>
      )}
      {shown && shown.length > 0 ? (
        <ul className="flex flex-col md:max-h-72 md:overflow-y-auto">
          {shown.map((video) => (
            <FoundVideoRow
              key={video.videoId}
              onTick={
                byHand
                  ? (ticked) =>
                      onChoose({
                        ...choice,
                        picked: ticked
                          ? [...choice.picked, video.videoId]
                          : choice.picked.filter((id) => id !== video.videoId),
                      })
                  : undefined
              }
              present={isPresent(video.videoId)}
              ticked={byHand ? choice.picked.includes(video.videoId) : true}
              video={video}
              videoId={video.videoId}
            />
          ))}
        </ul>
      ) : null}
      {list && list.videos.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">
          There are no public videos in this list.
        </p>
      ) : null}
    </section>
  );
};
