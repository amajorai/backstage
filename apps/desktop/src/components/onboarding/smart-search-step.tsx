// Turning on search by meaning.
import { Switch } from "@repo/ui/switch";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useState } from "react";
import { SkeletonBox } from "@/components/shared/loading-skeleton";
import { messageOf } from "@/lib/error-message";
import { runningEmbeddingDownload } from "@/lib/local-embedding";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

function smartSearchDescription({
  isWorking,
  downloadPct,
  ready,
  provider,
  error,
}: {
  isWorking: boolean;
  downloadPct: number | null;
  ready: boolean | null;
  provider: "local" | "gemini" | "cloud";
  error: string | null;
}): string {
  if (error) {
    return `Could not set up search (${error}). Try again here or in Settings > AI.`;
  }
  if (provider !== "local") {
    return ready
      ? "Find a project by describing how it looks. Uses your AI provider."
      : "Find a project by describing how it looks. Add an AI provider key in Settings > AI first.";
  }
  if (isWorking) {
    return downloadPct === null
      ? "Setting up search. This can take a few minutes."
      : `Downloading the search model: ${downloadPct}% of 880 MB.`;
  }
  return ready
    ? "Find a project by describing how it looks. Runs on this device."
    : "Find a project by describing how it looks. Turning it on downloads an 880 MB model once. After that it works offline.";
}

export function SmartSearchStep() {
  const { semanticSearchEnabled, setSemanticSearchEnabled } =
    useAppSettingsStore();
  const [ready, setReady] = useState<boolean | null>(null);
  const [provider, setProvider] = useState<"local" | "gemini" | "cloud">(
    "local"
  );
  const [isWorking, setIsWorking] = useState(
    () => runningEmbeddingDownload() !== null
  );
  const [downloadPct, setDownloadPct] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    import("@/lib/embedding-provider")
      .then(({ getEmbeddingProviderStatus }) => getEmbeddingProviderStatus())
      .then((s) => {
        setProvider(s.provider);
        setReady(s.ready);
      })
      .catch(() => setReady(false));
  }, []);

  useEffect(() => {
    const p = listen<{ downloaded: number; total: number }>(
      "embedding-download-progress",
      (e) => {
        if (e.payload.total > 0) {
          setDownloadPct(
            Math.round((e.payload.downloaded / e.payload.total) * 100)
          );
        }
      }
    );
    return () => {
      p.then((un) => un());
    };
  }, []);

  // Back on this step during a download: follow it. The step that started it
  // turns search on when it is done.
  useEffect(() => {
    let open = true;
    const follow = async (running: Promise<void>) => {
      let problem: string | null = null;
      try {
        await running;
      } catch (err) {
        problem = messageOf(err);
      }
      if (open) {
        setReady(problem === null);
        setError(problem);
        setIsWorking(false);
        setDownloadPct(null);
      }
    };
    const running = runningEmbeddingDownload();
    if (running) {
      follow(running);
    }
    return () => {
      open = false;
    };
  }, []);

  const handleToggle = useCallback(
    async (enabled: boolean) => {
      setError(null);
      if (!enabled) {
        await setSemanticSearchEnabled(false);
        return;
      }
      setIsWorking(true);
      try {
        const { ensureEmbeddingModelsReady, getActiveEmbeddingModelVersion } =
          await import("@/lib/embedding-provider");
        if (!ready) {
          // No-op on the Gemini fallback build; downloads models locally.
          await ensureEmbeddingModelsReady();
          setReady(true);
        }
        // Purge any incompatible vectors from a previous model before enabling.
        const { clearEmbeddingsOtherModel } = await import(
          "@/lib/semantic-search"
        );
        const modelVersion = await getActiveEmbeddingModelVersion();
        await clearEmbeddingsOtherModel(modelVersion).catch(() => undefined);
        await setSemanticSearchEnabled(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        await setSemanticSearchEnabled(false);
      } finally {
        setIsWorking(false);
        setDownloadPct(null);
      }
    },
    [ready, setSemanticSearchEnabled]
  );

  return (
    <div className="flex w-full flex-col gap-3">
      <div
        className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3"
        style={{ animation: "fade-slide-up 0.38s ease-out 120ms both" }}
      >
        <div className="flex-1 pr-4">
          <p className="font-medium text-sm">Search by description</p>
          <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
            {smartSearchDescription({
              isWorking,
              downloadPct,
              ready,
              provider,
              error,
            })}
          </p>
        </div>
        {isWorking ? (
          <SkeletonBox height={20} radius="999px" width={36} />
        ) : (
          <Switch
            checked={semanticSearchEnabled}
            // A cloud provider without a key cannot index anything yet.
            disabled={
              ready === null ||
              (provider !== "local" && !ready && !semanticSearchEnabled)
            }
            onCheckedChange={handleToggle}
          />
        )}
      </div>
    </div>
  );
}
