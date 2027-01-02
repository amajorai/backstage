// Gives several videos a style: pick them, follow the work, and read a line
// per video about how it went.

import { Button } from "@repo/ui/button";
import { Checkbox } from "@repo/ui/checkbox";
import {
  Credenza,
  CredenzaBody,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { Input } from "@repo/ui/input";
import { Spinner } from "@repo/ui/spinner";
import { useEffect, useId, useRef, useState } from "react";
import {
  click as playClick,
  error as playError,
  success as playSuccess,
} from "@/lib/sounds";
import { beginJob } from "@/lib/updates/running-jobs";
import { cn } from "@/lib/utils";
import { useRecordingsStore } from "@/stores/use-recordings-store";
import {
  formatRecordingDuration,
  type RecordingItem,
  visibleRecordings,
} from "@/studio/lib/recording-library";
import {
  applyStyleToProjects,
  type ProjectResult,
} from "@/studio/presets/edit-style/apply-to-projects";
import type { EditStyle } from "@/studio/presets/edit-style/types";

/** From this many videos on, a search field helps. */
const SEARCH_FROM = 8;

const RESULT_WORDS: Record<ProjectResult["status"], string> = {
  applied: "Applied",
  same: "Already like this",
  failed: "Not applied",
};

const countWords = (count: number): string =>
  `${count} ${count === 1 ? "video" : "videos"}`;

interface VideoChoiceProps {
  item: RecordingItem;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

const VideoChoice = ({ item, checked, onChange }: VideoChoiceProps) => {
  const id = useId();
  return (
    <li className="flex items-center gap-3 py-1.5">
      <Checkbox
        checked={checked}
        id={id}
        onCheckedChange={(next) => {
          playClick();
          onChange(next === true);
        }}
      />
      <label
        className="flex min-w-0 flex-1 cursor-pointer items-baseline justify-between gap-3 text-sm"
        htmlFor={id}
      >
        <span className="truncate">{item.name}</span>
        <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
          {formatRecordingDuration(item.durationMs)}
        </span>
      </label>
    </li>
  );
};

interface VideoLineProps {
  name: string;
  result: ProjectResult | undefined;
  working: boolean;
}

const VideoLine = ({ name, result, working }: VideoLineProps) => (
  <li className="flex flex-col gap-0.5 py-1.5">
    <span className="flex items-center justify-between gap-3 text-sm">
      <span className="truncate">{name}</span>
      <span
        className={cn(
          "flex shrink-0 items-center gap-1.5 text-muted-foreground text-xs",
          result?.status === "failed" && "text-destructive"
        )}
      >
        {working ? <Spinner className="size-3" /> : null}
        {working ? "Working on it" : null}
        {result ? RESULT_WORDS[result.status] : null}
        {result || working ? null : "Not done"}
      </span>
    </span>
    {result?.note ? (
      <span className="text-muted-foreground text-xs">{result.note}</span>
    ) : null}
  </li>
);

interface Run {
  videos: RecordingItem[];
  results: readonly ProjectResult[];
  running: boolean;
}

const runTitle = ({ videos, results, running }: Run): string => {
  if (running) {
    return `Video ${Math.min(results.length + 1, videos.length)} of ${videos.length}`;
  }
  const fine = results.filter(({ status }) => status !== "failed").length;
  return `${fine} of ${countWords(videos.length)} done`;
};

interface ApplyToVideosDialogProps {
  name: string;
  style: EditStyle;
  onClose: () => void;
}

export const ApplyToVideosDialog = ({
  name,
  style,
  onClose,
}: ApplyToVideosDialogProps) => {
  const items = useRecordingsStore((state) => state.items);
  const isLoaded = useRecordingsStore((state) => state.isLoaded);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [run, setRun] = useState<Run | null>(null);
  const [stopping, setStopping] = useState(false);
  const stopped = useRef(false);
  const all = visibleRecordings(items, "");
  const shown = visibleRecordings(items, query);
  const picked = all.filter(({ id }) => chosen.has(id));

  useEffect(() => {
    const store = useRecordingsStore.getState();
    if (!store.isLoaded) {
      store.load().catch(() => undefined);
    }
    // The page is closed: the video in work is finished, no other begins.
    return () => {
      stopped.current = true;
    };
  }, []);

  const choose = (ids: readonly string[], on: boolean) => {
    const next = new Set(chosen);
    for (const id of ids) {
      if (on) {
        next.add(id);
      } else {
        next.delete(id);
      }
    }
    setChosen(next);
  };

  const apply = async () => {
    stopped.current = false;
    const videos = picked;
    setRun({ videos, results: [], running: true });
    const endJob = beginJob("Applying a style to videos");
    try {
      const results = await applyStyleToProjects(videos, style, {
        isStopped: () => stopped.current,
        onProgress: (_done, soFar) =>
          setRun({ videos, results: soFar, running: true }),
        onWritten: (id) => useRecordingsStore.getState().refreshProject(id),
      });
      setRun({ videos, results, running: false });
      if (results.some(({ status }) => status === "failed")) {
        playError();
      } else {
        playSuccess();
      }
    } finally {
      endJob();
    }
  };

  const allShownChosen =
    shown.length > 0 && shown.every(({ id }) => chosen.has(id));

  return (
    <Credenza
      onOpenChange={(open) => {
        // Closing would hide how it went: stop it first.
        if (!(open || run?.running)) {
          onClose();
        }
      }}
      open
    >
      <CredenzaContent>
        <CredenzaHeader>
          <CredenzaTitle>
            {run ? runTitle(run) : `Apply "${name}" to videos`}
          </CredenzaTitle>
          <CredenzaDescription>
            {run
              ? "To take the style off a video again, open it and press Undo."
              : "Every video gets the parts that are on. Each one can be undone when you open it."}
          </CredenzaDescription>
        </CredenzaHeader>
        <CredenzaBody className="flex flex-col gap-2">
          {run ? (
            <ul
              aria-live="polite"
              className="flex flex-col divide-y divide-border md:max-h-80 md:overflow-y-auto"
            >
              {run.videos.map((video, index) => (
                <VideoLine
                  key={video.id}
                  name={video.name}
                  result={run.results[index]}
                  working={run.running && index === run.results.length}
                />
              ))}
            </ul>
          ) : (
            <>
              {all.length >= SEARCH_FROM ? (
                <Input
                  aria-label="Search videos"
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search"
                  value={query}
                />
              ) : null}
              {all.length === 0 ? (
                <p className="py-4 text-center text-muted-foreground text-sm">
                  {isLoaded
                    ? "You have no videos yet. Record or import one first."
                    : "Looking for your videos"}
                </p>
              ) : (
                <ul className="flex flex-col px-3 md:max-h-80 md:overflow-y-auto">
                  {shown.map((item) => (
                    <VideoChoice
                      checked={chosen.has(item.id)}
                      item={item}
                      key={item.id}
                      onChange={(on) => choose([item.id], on)}
                    />
                  ))}
                </ul>
              )}
            </>
          )}
        </CredenzaBody>
        <CredenzaFooter>
          {run ? null : (
            <Button
              disabled={shown.length === 0}
              onClick={() => {
                playClick();
                choose(
                  shown.map(({ id }) => id),
                  !allShownChosen
                );
              }}
              variant="ghost"
            >
              {allShownChosen ? "Select none" : "Select all"}
            </Button>
          )}
          {run?.running ? (
            <Button
              disabled={stopping}
              onClick={() => {
                playClick();
                stopped.current = true;
                setStopping(true);
              }}
              variant="ghost"
            >
              {stopping ? "Stopping after this video" : "Stop"}
            </Button>
          ) : null}
          {run ? (
            <Button
              disabled={run.running}
              onClick={() => {
                playClick();
                onClose();
              }}
            >
              Done
            </Button>
          ) : (
            <Button
              disabled={picked.length === 0}
              onClick={() => {
                playClick();
                apply().catch(() => undefined);
              }}
            >
              {picked.length === 0
                ? "Apply"
                : `Apply to ${countWords(picked.length)}`}
            </Button>
          )}
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
};
