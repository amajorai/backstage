import { Button } from "@repo/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { Switch } from "@repo/ui/switch";
import { RefreshCw, Trash2 } from "lucide-react";
import { SettingRow } from "@/components/settings/setting-row";
import { useSemanticSearchSetup } from "@/components/settings/use-semantic-search-setup";
import { Skeleton, SkeletonBox } from "@/components/shared/loading-skeleton";
import { click, delete_, switchOff, switchOn } from "@/lib/sounds";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

const IDLE_OPTIONS = [
  { value: "60", label: "After 1 minute" },
  { value: "300", label: "After 5 minutes" },
  { value: "900", label: "After 15 minutes" },
  { value: "0", label: "Never" },
] as const;

const WHAT_IT_DOES = "Find projects by describing what is in them.";

type Setup = ReturnType<typeof useSemanticSearchSetup>;

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

/** The line under the switch: what search does, or how much is indexed. */
function describe(setup: Setup): string {
  const { enabled, status, counts } = setup;
  if (!status) {
    return WHAT_IT_DOES;
  }
  const where =
    status.provider === "local"
      ? "Runs on this device."
      : "Uses your AI provider.";
  if (enabled && counts) {
    const indexed =
      counts.total === null
        ? `${plural(counts.indexed, "project")} indexed.`
        : `${counts.indexed} of ${plural(counts.total, "project")} indexed.`;
    return `${indexed} ${where}`;
  }
  if (!enabled && status.provider === "local" && !status.ready) {
    return `${WHAT_IT_DOES} Turning it on downloads an 880 MB model once. After that it works offline.`;
  }
  return `${WHAT_IT_DOES} ${where}`;
}

/** A line of progress: a bar when the share done is known, Skullet when not. */
function ProgressNote({
  text,
  percent,
}: {
  text: string;
  percent: number | null;
}) {
  return (
    <div
      aria-live="polite"
      className="space-y-2 rounded-xl bg-[var(--bs-glass-solid)] px-4 py-3"
    >
      <p className="text-muted-foreground text-xs">{text}</p>
      {percent === null ? (
        <SkeletonBox height={6} radius="999px" width="100%" />
      ) : (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-primary/20">
          <div
            className="h-full bg-primary transition-all duration-300"
            style={{ width: `${percent}%` }}
          />
        </div>
      )}
    </div>
  );
}

function DownloadNote({ percent }: { percent: number | null }) {
  return (
    <ProgressNote
      percent={percent}
      text={
        percent === null
          ? "Getting the search model ready. This happens once and can take a few minutes."
          : `Downloading the search model, ${percent}%. This happens once.`
      }
    />
  );
}

function IndexingNote({
  indexing,
}: {
  indexing: NonNullable<Setup["indexing"]>;
}) {
  const { current, total, failed } = indexing;
  const failedText = failed > 0 ? ` ${failed} could not be indexed.` : "";
  return (
    <ProgressNote
      percent={total > 0 ? Math.round((current / total) * 100) : null}
      text={`Indexing projects, ${current} of ${total}.${failedText}`}
    />
  );
}

function FailedNote({ setup }: { setup: Setup }) {
  return (
    <div className="space-y-2 rounded-lg bg-destructive/10 px-4 py-3">
      <p className="font-medium text-destructive text-xs">
        {plural(setup.failed, "project")} could not be indexed
      </p>
      {setup.firstFailure && (
        <p className="break-all text-muted-foreground text-xs">
          {setup.firstFailure}
        </p>
      )}
      <Button
        onClick={() => {
          click();
          setup.retryFailed();
        }}
        size="sm"
        variant="outline"
      >
        <RefreshCw className="mr-1.5 size-3.5" />
        Try again
      </Button>
    </div>
  );
}

function ClearPrompt({ setup }: { setup: Setup }) {
  const busy = setup.clearing || setup.indexing !== null;
  return (
    <div className="space-y-3 rounded-xl bg-[var(--bs-glass-solid)] px-4 py-3">
      <p className="font-medium text-sm">Delete the search index?</p>
      <p className="text-muted-foreground text-xs leading-snug">
        Search is off. The index stays on disk, so search is ready again if you
        turn it back on. Delete it to free space.
      </p>
      <div className="flex gap-2">
        <Button
          onClick={() => {
            click();
            setup.keepIndex();
          }}
          size="sm"
          variant="ghost"
        >
          Keep
        </Button>
        <Button
          disabled={busy}
          onClick={() => {
            delete_();
            setup.clearIndex();
          }}
          size="sm"
          variant="destructive"
        >
          <Trash2 className="mr-1.5 size-3.5" />
          {setup.clearing ? "Deleting" : "Delete"}
        </Button>
      </div>
    </div>
  );
}

function IdleUnloadRow() {
  const secs = useAppSettingsStore((s) => s.embeddingIdleTimeoutSecs);
  const setSecs = useAppSettingsStore((s) => s.setEmbeddingIdleTimeoutSecs);
  return (
    <SettingRow
      description="Frees memory when search is not in use. The next search takes a moment longer."
      title="Unload model when idle"
    >
      <Select
        onValueChange={(v) => v && setSecs(Number(v))}
        value={String(secs)}
      >
        <SelectTrigger className="w-44">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {IDLE_OPTIONS.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </SettingRow>
  );
}

/**
 * Semantic search in Settings > AI: the switch, whether search can run and
 * why not, the model download, indexing progress, how many projects are in
 * the index, projects that could not be indexed, and deleting the index.
 */
export function SemanticSearchSettings() {
  const setup = useSemanticSearchSetup();
  const { enabled, status, download, indexing } = setup;
  const notReady = enabled && status !== null && !status.ready && !download;

  return (
    <div className="space-y-4">
      <p className="pl-2 font-medium text-muted-foreground text-xs">
        Semantic search
      </p>
      <Skeleton label="Checking search" loading={status === null}>
        <div className="space-y-2">
          <SettingRow
            description={describe(setup)}
            title="Search by description"
          >
            <Switch
              checked={enabled}
              disabled={status === null || download !== null}
              onCheckedChange={(on) => {
                if (on) {
                  switchOn();
                  setup.turnOn();
                } else {
                  switchOff();
                  setup.turnOff();
                }
              }}
            />
          </SettingRow>
          {notReady && (
            <SettingRow
              description={status?.reason ?? "Search is not set up yet"}
              title="Search is not ready"
            >
              {/* A provider key is added under AI providers above, so only
                  the on-device model gets a button here. */}
              {setup.canSetUp && (
                <Button
                  onClick={() => {
                    click();
                    setup.setUp();
                  }}
                  size="sm"
                  variant="outline"
                >
                  Set up
                </Button>
              )}
            </SettingRow>
          )}
          {download && <DownloadNote percent={download.percent} />}
          {enabled && status?.provider === "local" && !download && (
            <IdleUnloadRow />
          )}
          {indexing && <IndexingNote indexing={indexing} />}
          {enabled && !indexing && setup.failed > 0 && (
            <FailedNote setup={setup} />
          )}
          {setup.indexError && (
            <div className="rounded-lg bg-destructive/10 px-4 py-3">
              <p className="font-medium text-destructive text-xs">
                Could not read the search index
              </p>
              <p className="break-all text-muted-foreground text-xs">
                {setup.indexError}
              </p>
            </div>
          )}
          {setup.askClear && !enabled && <ClearPrompt setup={setup} />}
        </div>
      </Skeleton>
    </div>
  );
}
