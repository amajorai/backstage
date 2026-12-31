import { Badge } from "@repo/ui/badge";
import { Button } from "@repo/ui/button";
import { FramePanel } from "@repo/ui/frame";
import { toast } from "@yusufceng1z/ding-react";
import { KeyRound, Loader2, PlugZap, Trash2 } from "lucide-react";
import { useState } from "react";
import type { ProviderDefinition } from "@/lib/ai-providers/catalog";
import { removeProviderKey } from "@/lib/ai-providers/keys";
import { endpointReady } from "@/lib/ai-providers/sdk";
import {
  click as playClick,
  delete_ as playDelete,
  dialogOpen as playDialogOpen,
  success as playSuccess,
} from "@/lib/sounds";
import { useAiSettingsStore } from "@/stores/use-ai-settings-store";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { useProviderModelsStore } from "@/stores/use-provider-models-store";

export type ProviderStatus = "connected" | "no-key" | "needs-setup" | "local";

const STATUS_LABELS: Record<ProviderStatus, string> = {
  connected: "Connected",
  "no-key": "No key",
  "needs-setup": "Not set up",
  local: "On this computer",
};

export const useProviderStatus = (): ((
  provider: ProviderDefinition
) => ProviderStatus) => {
  const keyed = useAiSettingsStore((s) => s.keyed);
  const endpoints = useAiSettingsStore((s) => s.settings.endpoints);
  return (provider) => {
    if (provider.authKind === "local") {
      return "local";
    }
    if (!endpointReady(provider, endpoints)) {
      return "needs-setup";
    }
    if (provider.id === "custom") {
      return "connected";
    }
    return keyed[provider.id] ? "connected" : "no-key";
  };
};

export interface ProviderRowProps {
  onConnect: (provider: ProviderDefinition) => void;
  provider: ProviderDefinition;
  status: ProviderStatus;
}

export function ProviderRow({ provider, status, onConnect }: ProviderRowProps) {
  const endpoints = useAiSettingsStore((s) => s.settings.endpoints);
  const refreshKeys = useAiSettingsStore((s) => s.refreshKeys);
  const refreshModels = useProviderModelsStore((s) => s.refresh);
  const testing = useProviderModelsStore((s) => s.loading[provider.id]);
  const [removing, setRemoving] = useState(false);
  const connected = status === "connected";
  // The custom endpoint is removed as a whole: its key is optional.
  const removable =
    provider.id === "custom" ? provider.name : `${provider.name} key`;

  const handleTest = async () => {
    const result = await refreshModels(provider.id, endpoints);
    if (result.source === "live") {
      playSuccess();
      toast.success(
        `${provider.name}: ${result.models.length} models available`
      );
    } else {
      toast.error(result.error ?? `${provider.name} has no model list`);
    }
  };

  const handleRemove = async () => {
    setRemoving(true);
    try {
      await removeProviderKey(provider.id);
      if (provider.id === "custom") {
        const { settings, setEndpoints } = useAiSettingsStore.getState();
        await setEndpoints({ ...settings.endpoints, custom: undefined });
      }
      await refreshKeys();
      if (provider.id === "google") {
        // Gemini pre-processing for background removal needs this key.
        const { bgRemovalGeminiEnabled, setBgRemovalGeminiEnabled } =
          useAppSettingsStore.getState();
        if (bgRemovalGeminiEnabled) {
          await setBgRemovalGeminiEnabled(false);
        }
      }
      toast.success(`${removable} removed`);
    } catch {
      toast.error(`Could not remove the ${removable}`);
    } finally {
      setRemoving(false);
    }
  };

  return (
    <FramePanel className="flex items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <p className="font-medium text-sm">{provider.name}</p>
          <Badge variant={connected ? "default" : "secondary"}>
            {STATUS_LABELS[status]}
          </Badge>
        </div>
        <p className="truncate text-muted-foreground text-xs">
          {provider.description}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {(connected || status === "local") && (
          <Button
            aria-label={`Test ${provider.name}`}
            disabled={testing}
            onClick={() => {
              playClick();
              handleTest();
            }}
            size="sm"
            variant="ghost"
          >
            {testing ? (
              <Loader2 className="mr-1.5 size-3.5 animate-spin" />
            ) : (
              <PlugZap className="mr-1.5 size-3.5" />
            )}
            Test
          </Button>
        )}
        {provider.authKind !== "local" && (
          <Button
            onClick={() => {
              playDialogOpen();
              onConnect(provider);
            }}
            size="sm"
            variant={connected ? "ghost" : "default"}
          >
            <KeyRound className="mr-1.5 size-3.5" />
            {connected ? "Change" : "Add key"}
          </Button>
        )}
        {connected && (
          <Button
            aria-label={`Remove ${removable}`}
            disabled={removing}
            onClick={() => {
              playDelete();
              handleRemove();
            }}
            size="icon-sm"
            variant="ghost"
          >
            <Trash2 className="size-4 text-destructive" />
          </Button>
        )}
      </div>
    </FramePanel>
  );
}
