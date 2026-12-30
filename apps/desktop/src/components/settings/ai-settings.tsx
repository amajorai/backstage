// AI: its switch, and what sits behind it.
import { useEffect } from "react";
import { AgentSettings } from "@/components/settings/agent-settings";
import { AiProvidersSettings } from "@/components/settings/ai-providers-settings";
import { ProcessingSettings } from "@/components/settings/processing-settings";
import { SemanticSearchSettings } from "@/components/settings/semantic-search-settings";
import { SettingRow } from "@/components/settings/setting-row";
import { Skeleton } from "@/components/shared/loading-skeleton";
import { RELEASE_FEATURES } from "@/lib/release-features";
import { sampleList } from "@/lib/skeleton-samples";
import { useAiSettingsStore } from "@/stores/use-ai-settings-store";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

/**
 * The AI tabs read the providers and keys; this loads them first and shows
 * the tab once they are there.
 */
export function AiSettingsGate({ children }: { children: React.ReactNode }) {
  const loadAiSettings = useAiSettingsStore((s) => s.load);
  const aiSettingsLoaded = useAiSettingsStore((s) => s.loaded);

  useEffect(() => {
    loadAiSettings()
      .then(() => {
        if (!useAiSettingsStore.getState().keyed.google) {
          const { bgRemovalGeminiEnabled, setBgRemovalGeminiEnabled } =
            useAppSettingsStore.getState();
          if (bgRemovalGeminiEnabled) {
            setBgRemovalGeminiEnabled(false);
          }
        }
      })
      .catch(() => undefined);
  }, [loadAiSettings]);

  return (
    <Skeleton label="Loading AI settings" loading={!aiSettingsLoaded}>
      {aiSettingsLoaded ? children : <AiSettingsSample />}
    </Skeleton>
  );
}

/** Rows in the AI tab's layout, measured into its skeleton while it loads. */
function AiSettingsSample() {
  return (
    <div className="space-y-4">
      <p className="pl-2 font-medium text-muted-foreground text-xs">
        Section name
      </p>
      <div className="space-y-2">
        {sampleList(4, (i) => (
          <SettingRow
            description="A line that says what this setting does."
            key={i}
            title="Setting name"
          >
            <div className="h-8 w-24 rounded-md" skullet-block="" />
          </SettingRow>
        ))}
      </div>
    </div>
  );
}

export function AiSettings() {
  // Gemini pre-processing for background removal runs on the Gemini key.
  const hasGeminiKey = useAiSettingsStore((s) => s.keyed.google === true);

  return (
    <div className="space-y-6">
      <AiProvidersSettings />
      {RELEASE_FEATURES.semanticSearch && <SemanticSearchSettings />}
      <ProcessingSettings hasGeminiKey={hasGeminiKey} />
      {RELEASE_FEATURES.assistant && <AgentSettings />}
    </div>
  );
}
