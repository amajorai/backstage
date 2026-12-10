import { Button } from "@repo/ui/button";
import { Label } from "@repo/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { Textarea } from "@repo/ui/textarea";
import { AlertCircle, Settings, X } from "lucide-react";
import { useState } from "react";
import { SkeletonBox } from "@/components/shared/loading-skeleton";
import { estimateRouteCost, useImageRoute } from "@/hooks/use-image-route";
import type { BranchSource } from "@/lib/ai-project-generate";
import { isComposing } from "@/lib/shortcut-match";
import { click as playClick } from "@/lib/sounds";
import { useAiProjectRunsStore } from "@/stores/use-ai-project-runs-store";
import { useAiSettingsStore } from "@/stores/use-ai-settings-store";

/** A tree stays readable with up to four images per step. */
const COUNTS = [1, 2, 3, 4] as const;

interface SessionComposerProps {
  projectId: string;
  /** The image the next generation branches from, or null for a new tree. */
  source: BranchSource | null;
  /**
   * False while the picked image is still loading or when its file is
   * missing: generating then would silently start a new tree instead.
   */
  sourceReady: boolean;
  /** True when the picked image's file could not be found on disk. */
  sourceMissing: boolean;
  onSettings: () => void;
}

/**
 * The prompt, model and count, and the button that generates. Settings > AI
 * can change while a session is open (a key added from the notice below), so
 * the image route is read again when they do; the typed prompt is kept.
 */
export function SessionComposer(props: SessionComposerProps) {
  const routeKey = useAiSettingsStore((s) =>
    JSON.stringify([s.loaded, s.settings.routing.images, s.keyed])
  );
  const [prompt, setPrompt] = useState("");
  const [count, setCount] = useState(1);
  return (
    <ComposerBody
      {...props}
      count={count}
      key={routeKey}
      onCountChange={setCount}
      onPromptChange={setPrompt}
      prompt={prompt}
    />
  );
}

function ComposerBody({
  projectId,
  source,
  sourceReady,
  sourceMissing,
  onSettings,
  prompt,
  onPromptChange: setPrompt,
  count,
  onCountChange: setCount,
}: SessionComposerProps & {
  prompt: string;
  onPromptChange: (prompt: string) => void;
  count: number;
  onCountChange: (count: number) => void;
}) {
  const {
    imageRoute,
    routeError,
    routeChecked,
    model,
    setModel,
    modelChoices,
  } = useImageRoute();
  const run = useAiProjectRunsStore((s) => s.runs[projectId]);
  const error = useAiProjectRunsStore((s) => s.errors[projectId]);
  const { start, stop, dismissError } = useAiProjectRunsStore.getState();

  const canGenerate =
    imageRoute !== null && prompt.trim() !== "" && !run && sourceReady;

  const generate = () => {
    if (!(canGenerate && imageRoute)) {
      return;
    }
    playClick();
    start({
      projectId,
      prompt,
      count,
      model: { providerId: imageRoute.providerId, modelId: model },
      source,
    });
  };

  const cost = estimateRouteCost(
    imageRoute,
    model,
    count,
    Math.ceil(prompt.length / 4) || 25,
    source ? 1 : 0
  );

  if (routeChecked && !imageRoute) {
    return (
      <div className="flex flex-col gap-2 rounded-lg border border-yellow-500/50 bg-yellow-500/10 p-3 text-sm text-yellow-700 dark:text-yellow-500">
        <div className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">
            {routeError ??
              "Add a key for an image provider in Settings > AI to generate images."}
          </span>
        </div>
        <Button
          className="self-start"
          onClick={() => {
            playClick();
            onSettings();
          }}
          size="sm"
          variant="outline"
        >
          <Settings className="mr-1.5 size-3.5" />
          Open Settings
        </Button>
      </div>
    );
  }

  return (
    <section className="flex min-w-0 flex-col gap-2">
      <Label className="text-xs" htmlFor="session-prompt">
        {source ? "What should change?" : "Describe the image"}
      </Label>
      <Textarea
        className="min-h-24 resize-y"
        disabled={Boolean(run)}
        id="session-prompt"
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => {
          if (isComposing(e)) {
            return;
          }
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            generate();
          }
        }}
        placeholder={
          source
            ? "Make the sky stormy and add a red title"
            : "A bold YouTube thumbnail of a robot cooking pancakes"
        }
        value={prompt}
      />

      <div className="flex min-w-0 items-center gap-1.5">
        {routeChecked ? (
          <ModelSelect
            choices={modelChoices}
            disabled={!imageRoute || Boolean(run)}
            model={model}
            onChange={setModel}
          />
        ) : (
          <SkeletonBox
            className="min-w-0 flex-1"
            height="2rem"
            radius="0.375rem"
            width="auto"
          />
        )}
        <Select
          disabled={Boolean(run)}
          onValueChange={(v) => setCount(Number(v) || 1)}
          value={String(count)}
        >
          <SelectTrigger
            aria-label="Images per generation"
            className="h-8 w-16 shrink-0 text-xs"
          >
            <SelectValue>{count}×</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {COUNTS.map((n) => (
              <SelectItem key={n} value={String(n)}>
                {n}×
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center gap-2">
        {cost !== null && (
          <span className="text-[11px] text-muted-foreground tabular-nums">
            About ${cost.toFixed(3)}
          </span>
        )}
        <div className="flex-1" />
        {run ? (
          <Button
            onClick={() => {
              playClick();
              stop(projectId);
            }}
            size="sm"
            variant="secondary"
          >
            Stop
          </Button>
        ) : (
          <Button disabled={!canGenerate} onClick={generate} size="sm">
            {source ? "Generate branch" : "Generate"}
          </Button>
        )}
      </div>

      {sourceMissing && !run && (
        <p className="text-muted-foreground text-xs">
          The picked image's file is missing. Pick another image or start a new
          tree.
        </p>
      )}

      {run && (
        <div aria-live="polite" className="flex flex-col gap-1.5">
          <p className="text-muted-foreground text-xs">
            {run.total > 1
              ? `Generating, ${run.done} of ${run.total} done`
              : "Generating"}
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {Array.from({ length: run.total }, (_, i) => `slot-${i}`).map(
              (slot) => (
                <SkeletonBox
                  className="aspect-video"
                  height="auto"
                  key={slot}
                  radius="0.375rem"
                  width="100%"
                />
              )
            )}
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-destructive text-xs">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 flex-1 break-words">{error}</span>
          <button
            aria-label="Dismiss"
            className="shrink-0 rounded opacity-70 hover:opacity-100"
            onClick={() => dismissError(projectId)}
            type="button"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}
    </section>
  );
}

/** The image models of the provider set for images in Settings > AI. */
function ModelSelect({
  model,
  choices,
  disabled,
  onChange,
}: {
  model: string;
  choices: { label: string; value: string }[];
  disabled: boolean;
  onChange: (model: string) => void;
}) {
  return (
    <Select
      disabled={disabled}
      onValueChange={(v) => onChange(v ?? "")}
      value={model}
    >
      <SelectTrigger
        aria-label="Model"
        className="h-8 min-w-0 flex-1 overflow-hidden text-xs"
      >
        <SelectValue className="min-w-0">
          <span className="truncate">
            {choices.find((m) => m.value === model)?.label ?? model}
          </span>
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {choices.map((m) => (
          <SelectItem key={m.value} value={m.value}>
            {m.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
