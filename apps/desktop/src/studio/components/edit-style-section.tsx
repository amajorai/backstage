// A saved style in the editor: choose it and its parts, see this video's
// numbers now and after, and apply it as one undo step.

import { Button } from "@repo/ui/button";
import { toast } from "@yusufceng1z/ding-react";
import { ArrowRight, Check, Loader2, WandSparkles } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { runPresetTask } from "@/components/presets/run-preset-task";
import { Skeleton } from "@/components/shared/loading-skeleton";
import { click as playClick, success as playSuccess } from "@/lib/sounds";
import { useTabsStore } from "@/stores/use-tabs-store";
import { InspectorSection } from "@/studio/components/InspectorSection";
import { SwitchField } from "@/studio/components/SwitchField";
import {
  applyEditStyle,
  type StyleContext,
  withParts,
} from "@/studio/presets/edit-style/apply";
import { checkEdit } from "@/studio/presets/edit-style/check";
import {
  applyEditStyleToEditor,
  readStyleContext,
} from "@/studio/presets/edit-style/edit-style-actions";
import { useEditStylesStore } from "@/studio/presets/edit-style/edit-style-store";
import type {
  EditStyle,
  StyleCheck,
  StylePartKey,
} from "@/studio/presets/edit-style/types";
import { ChoiceField } from "@/studio/references/components/choice-field";
import {
  describePart,
  PART_TITLES,
  partsOf,
  partsOn,
} from "@/studio/references/components/style-words";
import { joinWords } from "@/studio/references/findings";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";
import type { Transcript } from "@/studio/types";

const CHOICE_KEY = "backstage:edit-style-section:style";
const NOT_CHOSEN = "";

const readChoice = (): string => {
  try {
    return localStorage.getItem(CHOICE_KEY) ?? NOT_CHOSEN;
  } catch {
    return NOT_CHOSEN;
  }
};

const saveChoice = (styleId: string): void => {
  try {
    localStorage.setItem(CHOICE_KEY, styleId);
  } catch {
    // Storage is full or blocked: only the next start forgets it.
  }
};

const openStylesPage = (): void => {
  playClick();
  useTabsStore.getState().openPageTab("styles");
};

/** What was read of the video, and what it was read from. */
interface ReadVideo {
  context: StyleContext;
  /** The pauses were listened for: the pace can be compared. */
  listened: boolean;
  transcripts: Transcript[] | undefined;
}

/** What this style needs to hear was listened for. */
const hasHeard = ({ context, listened }: ReadVideo, style: EditStyle) =>
  (listened || !style.pace?.on) &&
  (context.voice !== undefined || !style.sound?.on);

interface Comparison {
  before: StyleCheck[];
  after: StyleCheck[];
}

/** The numbers now and with the style, once the video was read. */
const useComparison = (
  wanted: EditStyle | null,
  read: ReadVideo | null
): Comparison | null => {
  const edit = useDeferredValue(useVideoEditor((state) => state.edit));
  const project = useVideoEditor((state) => state.project);
  return useMemo(() => {
    const ready =
      wanted &&
      read &&
      read.transcripts === project.transcripts &&
      hasHeard(read, wanted);
    if (!ready) {
      return null;
    }
    const context = { ...read.context, project };
    return {
      before: checkEdit(edit, wanted, context),
      after: checkEdit(applyEditStyle(edit, wanted, context), wanted, context),
    };
  }, [edit, project, wanted, read]);
};

const ComparisonRow = ({
  before,
  after,
}: {
  before: StyleCheck | undefined;
  after: StyleCheck;
}) => {
  const now = before?.actual ?? "None";
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-muted-foreground">{after.label}</dt>
      <dd className="flex min-w-0 flex-col items-end text-right tabular-nums">
        <span className="flex flex-wrap items-center justify-end gap-x-1.5">
          {now === after.actual ? null : (
            <>
              <span className="text-muted-foreground">{now}</span>
              <ArrowRight
                aria-hidden="true"
                className="size-3 shrink-0 text-muted-foreground"
              />
              <span className="sr-only">becomes</span>
            </>
          )}
          <span>{after.actual}</span>
          {after.matches ? (
            <>
              <Check
                aria-hidden="true"
                className="size-3.5 shrink-0 text-emerald-500"
              />
              <span className="sr-only">as in the style</span>
            </>
          ) : null}
        </span>
        {after.matches ? null : (
          <span className="text-muted-foreground">Style: {after.target}</span>
        )}
      </dd>
    </div>
  );
};

const ComparisonList = ({ before, after }: Comparison) => (
  <dl className="flex flex-col gap-1.5 rounded-xl bg-muted/60 px-3 py-2.5 text-xs">
    {after.map((check) => (
      <ComparisonRow
        after={check}
        before={before.find(
          ({ part, key }) => part === check.part && key === check.key
        )}
        key={`${check.part}-${check.key}`}
      />
    ))}
  </dl>
);

const reportApplied = (name: string, checks: readonly StyleCheck[]): void => {
  playSuccess();
  const off = checks
    .filter(({ matches }) => !matches)
    .map(({ label }) => label.toLowerCase());
  toast.success(`Applied "${name}"`, {
    description:
      off.length > 0 ? `Not the same yet: ${joinWords(off)}.` : undefined,
  });
};

const NoStyles = () => (
  <div className="flex flex-col items-start gap-2">
    <p className="text-muted-foreground text-xs">
      Make a style from videos whose editing you like, then apply it here.
    </p>
    <Button onClick={openStylesPage} size="sm" variant="secondary">
      <WandSparkles />
      Make a style
    </Button>
  </div>
);

const StylePicker = () => {
  const editor = useVideoEditorStore();
  const styles = useEditStylesStore((state) => state.presets);
  const locked = useVideoEditor((state) => state.edit.mainTrack?.locked);
  const [chosenId, setChosenId] = useState(readChoice);
  // Parts chosen here, for that style only: the style itself stays.
  const [picked, setPicked] = useState<{
    styleId: string;
    parts: StylePartKey[];
  } | null>(null);
  const [read, setRead] = useState<ReadVideo | null>(null);
  const [busy, setBusy] = useState<"reading" | "applying" | null>(null);
  const reads = useRef(0);

  const chosen = styles.find(({ id }) => id === chosenId);
  const style = chosen?.value ?? null;
  const own = picked?.styleId === chosen?.id ? picked?.parts : undefined;
  const parts = useMemo(
    () => own ?? (style ? partsOn(style) : []),
    [own, style]
  );
  const wanted = useMemo(
    () => (style ? withParts(style, parts) : null),
    [style, parts]
  );
  const comparison = useComparison(wanted, read);
  const trackLocked = locked === true && wanted?.pace?.on === true;

  /** Reads the words of this video, and the sound for the parts that need it. */
  const compare = async (next: EditStyle) => {
    reads.current += 1;
    const turn = reads.current;
    setBusy("reading");
    await runPresetTask(async () => {
      const { transcripts } = editor.getState().project;
      const context = await readStyleContext(editor, next);
      if (turn === reads.current) {
        setRead({ context, listened: next.pace?.on === true, transcripts });
      }
    }, "The video could not be compared with the style");
    if (turn === reads.current) {
      setBusy(null);
    }
  };

  const startCompare = (next: EditStyle) => {
    compare(next).catch(() => undefined);
  };

  const choose = (styleId: string) => {
    saveChoice(styleId);
    setChosenId(styleId);
    setPicked(null);
    const next = styles.find(({ id }) => id === styleId);
    if (next) {
      startCompare(next.value);
    }
  };

  const toggle = (styleId: string, part: StylePartKey, on: boolean) => {
    const next = on
      ? [...parts, part]
      : parts.filter((candidate) => candidate !== part);
    setPicked({ styleId, parts: next });
    // The sound is only listened to for the parts that need it.
    if (on && style && read && !hasHeard(read, withParts(style, next))) {
      startCompare(withParts(style, next));
    }
  };

  const apply = async (name: string, next: EditStyle) => {
    setBusy("applying");
    await runPresetTask(async () => {
      reportApplied(name, await applyEditStyleToEditor(editor, next));
    }, "The style could not be applied");
    setBusy(null);
  };

  return (
    <>
      <ChoiceField
        disabled={busy === "applying"}
        label="Style"
        onChange={choose}
        options={[
          ...(chosen ? [] : [{ value: NOT_CHOSEN, label: "Choose a style" }]),
          ...styles.map(({ id, name }) => ({ value: id, label: name })),
        ]}
        value={chosen?.id ?? NOT_CHOSEN}
      />
      {chosen && wanted ? (
        <>
          {partsOf(chosen.value).map((part) => (
            <SwitchField
              checked={parts.includes(part)}
              description={describePart(chosen.value, part) ?? undefined}
              disabled={busy === "applying"}
              key={part}
              label={PART_TITLES[part]}
              onChange={(on) => toggle(chosen.id, part, on)}
            />
          ))}
          {comparison && comparison.after.length > 0 ? (
            <ComparisonList {...comparison} />
          ) : null}
          {busy === "reading" ? (
            <output className="flex items-center gap-2 text-muted-foreground text-xs">
              <Loader2
                aria-hidden="true"
                className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none"
              />
              Comparing with this video
            </output>
          ) : null}
          {trackLocked ? (
            <p className="text-muted-foreground text-xs">
              The video track is locked. Unlock it, or switch off the pace.
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button
              className="flex-1"
              disabled={busy !== null || parts.length === 0 || trackLocked}
              onClick={() => {
                apply(chosen.name, wanted).catch(() => undefined);
              }}
              size="sm"
            >
              {busy === "applying" ? (
                <Loader2 className="animate-spin motion-reduce:animate-none" />
              ) : (
                <WandSparkles />
              )}
              Apply
            </Button>
            {comparison || busy === "reading" || parts.length === 0 ? null : (
              <Button
                className="flex-1"
                disabled={busy !== null}
                onClick={() => {
                  playClick();
                  startCompare(wanted);
                }}
                size="sm"
                variant="secondary"
              >
                Compare
              </Button>
            )}
          </div>
        </>
      ) : null}
    </>
  );
};

export const EditStyleSection = () => {
  const loaded = useEditStylesStore((state) => state.loaded);
  const empty = useEditStylesStore((state) => state.presets.length === 0);

  useEffect(() => {
    useEditStylesStore
      .getState()
      .load()
      .catch(() => undefined);
  }, []);

  return (
    <InspectorSection
      actions={
        loaded && !empty ? (
          <Button onClick={openStylesPage} size="xs" variant="ghost">
            Open styles
          </Button>
        ) : null
      }
      title="Style"
    >
      {loaded ? null : (
        <Skeleton label="Loading your styles" loading>
          <Button className="w-full" size="sm" variant="secondary">
            Choose a style
          </Button>
        </Skeleton>
      )}
      {loaded && empty ? <NoStyles /> : null}
      {loaded && !empty ? <StylePicker /> : null}
    </InspectorSection>
  );
};
