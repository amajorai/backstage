import { Frame, FrameHeader } from "@repo/ui/frame";
import { useEffect, useState } from "react";
import { FeatureRouting } from "@/components/settings/ai-feature-routing";
import {
  ProviderRow,
  useProviderStatus,
} from "@/components/settings/ai-provider-row";
import { ProviderKeyDialog } from "@/components/settings/provider-key-dialog";
import { PROVIDERS, type ProviderDefinition } from "@/lib/ai-providers/catalog";
import { useAiSettingsStore } from "@/stores/use-ai-settings-store";

/**
 * Settings > AI: the providers Backstage can use (keys, local apps, custom
 * endpoints) and which provider each feature runs on. Agents (ACP) are set
 * up below this section in SettingsPage.
 */
export function AiProvidersSettings() {
  const load = useAiSettingsStore((s) => s.load);
  const loaded = useAiSettingsStore((s) => s.loaded);
  const statusOf = useProviderStatus();
  const [dialogProvider, setDialogProvider] =
    useState<ProviderDefinition | null>(null);
  const [localEmbeddings, setLocalEmbeddings] = useState(false);

  useEffect(() => {
    load().catch(() => undefined);
    import("@/lib/embedding-provider")
      .then(({ isLocalEmbeddingAvailable }) => isLocalEmbeddingAvailable())
      .then(setLocalEmbeddings)
      .catch(() => setLocalEmbeddings(false));
  }, [load]);

  if (!loaded) {
    return (
      <div className="py-8 text-center text-muted-foreground text-sm">
        Loading…
      </div>
    );
  }

  const cloud = PROVIDERS.filter((provider) => provider.authKind !== "local");
  const local = PROVIDERS.filter((provider) => provider.authKind === "local");

  return (
    <div className="space-y-4">
      <p className="mb-3 pl-2 font-medium text-muted-foreground text-xs">
        AI providers
      </p>
      <FeatureRouting localEmbeddings={localEmbeddings} />
      <Frame>
        <FrameHeader className="px-4 py-3">
          <p className="font-medium text-sm">API keys</p>
          <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
            Keys stay in your system's secure storage and are sent only to their
            provider.
          </p>
        </FrameHeader>
        {cloud.map((provider) => (
          <ProviderRow
            key={provider.id}
            onConnect={setDialogProvider}
            provider={provider}
            status={statusOf(provider)}
          />
        ))}
      </Frame>
      <Frame>
        <FrameHeader className="px-4 py-3">
          <p className="font-medium text-sm">On this computer</p>
          <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
            Models served by an app on this computer. Nothing leaves your
            machine.
          </p>
        </FrameHeader>
        {local.map((provider) => (
          <ProviderRow
            key={provider.id}
            onConnect={setDialogProvider}
            provider={provider}
            status={statusOf(provider)}
          />
        ))}
      </Frame>
      <ProviderKeyDialog
        onOpenChange={(open) => {
          if (!open) {
            // A save that ends late must not close another provider's dialog.
            setDialogProvider((current) =>
              current === dialogProvider ? null : current
            );
          }
        }}
        open={dialogProvider !== null}
        provider={dialogProvider}
      />
    </div>
  );
}
