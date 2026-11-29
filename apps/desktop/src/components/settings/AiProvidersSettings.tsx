import { Badge } from "@repo/ui/badge";
import { Button } from "@repo/ui/button";
import { Frame, FrameHeader, FramePanel } from "@repo/ui/frame";
import { Input } from "@repo/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { KeyRound, Loader2, PlugZap, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { sileo } from "sileo";
import { ProviderKeyDialog } from "@/components/settings/ProviderKeyDialog";
import {
  getProvider,
  PROVIDERS,
  type ProviderCapability,
  type ProviderDefinition,
} from "@/lib/ai-providers/catalog";
import { SEARCH_EMBEDDING_PROVIDERS } from "@/lib/ai-providers/embeddings";
import { removeProviderKey } from "@/lib/ai-providers/keys";
import { modelsWith } from "@/lib/ai-providers/model-lists";
import { defaultModelFor } from "@/lib/ai-providers/routing";
import { endpointReady } from "@/lib/ai-providers/sdk";
import type { ProviderModelRef } from "@/lib/ai-providers/settings";
import * as sounds from "@/lib/sounds";
import { useAiSettingsStore } from "@/stores/use-ai-settings-store";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import {
  modelsForProvider,
  useProviderModelsStore,
} from "@/stores/use-provider-models-store";

type ProviderStatus = "connected" | "no-key" | "needs-setup" | "local";

const STATUS_LABELS: Record<ProviderStatus, string> = {
  connected: "Connected",
  "no-key": "No key",
  "needs-setup": "Not set up",
  local: "On this computer",
};

const useProviderStatus = (): ((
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

interface ProviderRowProps {
  onConnect: (provider: ProviderDefinition) => void;
  provider: ProviderDefinition;
  status: ProviderStatus;
}

function ProviderRow({ provider, status, onConnect }: ProviderRowProps) {
  const endpoints = useAiSettingsStore((s) => s.settings.endpoints);
  const refreshKeys = useAiSettingsStore((s) => s.refreshKeys);
  const refreshModels = useProviderModelsStore((s) => s.refresh);
  const testing = useProviderModelsStore((s) => s.loading[provider.id]);
  const [removing, setRemoving] = useState(false);
  const connected = status === "connected";

  const handleTest = async () => {
    const result = await refreshModels(provider.id, endpoints);
    if (result.source === "live") {
      sounds.success();
      sileo.success({
        title: `${provider.name}: ${result.models.length} models available`,
      });
    } else {
      sileo.error({
        title: result.error ?? `${provider.name} has no model list`,
      });
    }
  };

  const handleRemove = async () => {
    setRemoving(true);
    try {
      await removeProviderKey(provider.id);
      await refreshKeys();
      if (provider.id === "google") {
        // Gemini pre-processing for background removal needs this key.
        const { bgRemovalGeminiEnabled, setBgRemovalGeminiEnabled } =
          useAppSettingsStore.getState();
        if (bgRemovalGeminiEnabled) {
          await setBgRemovalGeminiEnabled(false);
        }
      }
      sileo.success({ title: `${provider.name} key removed` });
    } catch {
      sileo.error({ title: `Could not remove the ${provider.name} key` });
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
              sounds.click();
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
              sounds.dialogOpen();
              onConnect(provider);
            }}
            size="sm"
            variant={connected ? "ghost" : "default"}
          >
            <KeyRound className="mr-1.5 size-3.5" />
            {connected ? "Change" : "Add key"}
          </Button>
        )}
        {connected && provider.id !== "custom" && (
          <Button
            aria-label={`Remove ${provider.name} key`}
            disabled={removing}
            onClick={() => {
              sounds.delete_();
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

interface ModelSelectProps {
  capability: ProviderCapability;
  onChange: (modelId: string) => void;
  providerId: string;
  value: string;
}

/** The models of one provider that can do `capability`, with a refresh, or a text box when there is no list. */
function ModelSelect({
  providerId,
  capability,
  value,
  onChange,
}: ModelSelectProps) {
  const lists = useProviderModelsStore((s) => s.lists);
  const loading = useProviderModelsStore((s) => s.loading[providerId]);
  const refresh = useProviderModelsStore((s) => s.refresh);
  const endpoints = useAiSettingsStore((s) => s.settings.endpoints);
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const models = modelsWith(modelsForProvider(lists, providerId), capability);
  const options =
    value && !models.some((entry) => entry.id === value)
      ? [{ id: value, name: value }, ...models]
      : models;

  if (options.length === 0) {
    return (
      <Input
        aria-label="Model or deployment name"
        className="h-8 w-48"
        onBlur={() => {
          if (draft.trim() && draft.trim() !== value) {
            onChange(draft.trim());
          }
        }}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && draft.trim()) {
            onChange(draft.trim());
          }
        }}
        placeholder="Model name"
        value={draft}
      />
    );
  }

  return (
    <div className="flex items-center gap-1">
      <Select
        onValueChange={(next) => {
          if (typeof next === "string" && next) {
            onChange(next);
          }
        }}
        value={value}
      >
        <SelectTrigger aria-label="Model" className="w-60" size="sm">
          <SelectValue>
            {options.find((entry) => entry.id === value)?.name ??
              "Pick a model"}
          </SelectValue>
        </SelectTrigger>
        <SelectContent className="w-auto min-w-(--anchor-width) max-w-96">
          {options.map((entry) => (
            <SelectItem key={entry.id} value={entry.id}>
              {entry.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        aria-label="Refresh model list"
        disabled={loading}
        onClick={() => {
          sounds.click();
          refresh(providerId, endpoints);
        }}
        size="icon-sm"
        variant="ghost"
      >
        <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
      </Button>
    </div>
  );
}

interface RouteRowProps {
  children: React.ReactNode;
  description: string;
  title: string;
}

function RouteRow({ title, description, children }: RouteRowProps) {
  return (
    <FramePanel className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-40 flex-1">
        <p className="font-medium text-sm">{title}</p>
        <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
          {description}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </FramePanel>
  );
}

const providerLabel = (providerId: string, ready: boolean): string => {
  const name = getProvider(providerId)?.name ?? providerId;
  return ready ? name : `${name} (no key)`;
};

/** Providers to offer for a capability: the ready ones, plus the current one so it stays visible. */
const providerChoices = (
  capability: ProviderCapability,
  isReady: (providerId: string) => boolean,
  current: string | null,
  only?: readonly string[]
): { id: string; label: string }[] =>
  PROVIDERS.filter(
    (provider) =>
      provider.capabilities.includes(capability) &&
      (!only || only.includes(provider.id)) &&
      (isReady(provider.id) || provider.id === current)
  ).map((provider) => ({
    id: provider.id,
    label: providerLabel(provider.id, isReady(provider.id)),
  }));

const firstModel = (
  providerId: string,
  capability: ProviderCapability,
  lists: ReturnType<typeof useProviderModelsStore.getState>["lists"]
): string => {
  const listed = modelsWith(modelsForProvider(lists, providerId), capability);
  if (listed[0]) {
    return listed[0].id;
  }
  if (capability === "image") {
    return defaultModelFor(providerId, "image") ?? "";
  }
  if (capability === "text" || capability === "tools") {
    return defaultModelFor(providerId, "text") ?? "";
  }
  return "";
};

const AGENT_PREFIX = "agent:";
const PROVIDER_PREFIX = "provider:";

function FeatureRouting({ localEmbeddings }: { localEmbeddings: boolean }) {
  const settings = useAiSettingsStore((s) => s.settings);
  const isReady = useAiSettingsStore((s) => s.isReady);
  // Subscribing to `keyed` re-renders the choices when a key is added.
  useAiSettingsStore((s) => s.keyed);
  const setTextRoute = useAiSettingsStore((s) => s.setTextRoute);
  const setImageRoute = useAiSettingsStore((s) => s.setImageRoute);
  const setEmbeddingRoute = useAiSettingsStore((s) => s.setEmbeddingRoute);
  const setAgentModel = useAiSettingsStore((s) => s.setAgentModel);
  const lists = useProviderModelsStore((s) => s.lists);
  const acpAgents = useAppSettingsStore((s) => s.acpAgents);
  const semanticSearchEnabled = useAppSettingsStore(
    (s) => s.semanticSearchEnabled
  );

  const { text, images, embeddings } = settings.routing;
  const textValue =
    text.kind === "agent"
      ? `${AGENT_PREFIX}${text.agentId}`
      : `${PROVIDER_PREFIX}${text.providerId}`;
  const textProviders = providerChoices(
    "text",
    isReady,
    text.kind === "provider" ? text.providerId : null
  );
  const imageProviders = providerChoices("image", isReady, images.providerId);
  const searchProviders = providerChoices(
    "embeddings",
    isReady,
    embeddings.kind === "provider" ? embeddings.providerId : null,
    SEARCH_EMBEDDING_PROVIDERS
  );
  const agentProviders = providerChoices(
    "tools",
    isReady,
    settings.agentModel?.providerId ?? null
  );

  /** Changing the search model makes old vectors useless; purge them so search re-indexes. */
  const purgeOtherVectors = useCallback(async () => {
    if (!semanticSearchEnabled) {
      return;
    }
    const [{ getActiveEmbeddingModelVersion }, { clearEmbeddingsOtherModel }] =
      await Promise.all([
        import("@/lib/embedding-provider"),
        import("@/lib/semantic-search"),
      ]);
    await clearEmbeddingsOtherModel(await getActiveEmbeddingModelVersion());
    sileo.info({
      title: "Search will index your projects again with the new model",
    });
  }, [semanticSearchEnabled]);

  const searchValue =
    embeddings.kind === "provider"
      ? `${PROVIDER_PREFIX}${embeddings.providerId}`
      : embeddings.kind;

  const searchLabel = (() => {
    if (embeddings.kind === "auto") {
      return "Automatic";
    }
    if (embeddings.kind === "local") {
      return "On this device";
    }
    return providerLabel(embeddings.providerId, isReady(embeddings.providerId));
  })();

  const textLabel =
    text.kind === "agent"
      ? `Agent: ${acpAgents.find((agent) => agent.id === text.agentId)?.name ?? "removed agent"}`
      : providerLabel(text.providerId, isReady(text.providerId));

  return (
    <Frame>
      <FrameHeader className="px-4 py-3">
        <p className="font-medium text-sm">Features</p>
        <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
          Pick the provider and model each AI feature uses.
        </p>
      </FrameHeader>
      <RouteRow
        description="Carousel copy, auto rename and prompts. An agent uses your Claude, ChatGPT or other subscription through its CLI."
        title="Text"
      >
        <Select
          onValueChange={(next) => {
            if (typeof next !== "string") {
              return;
            }
            if (next.startsWith(AGENT_PREFIX)) {
              setTextRoute({
                kind: "agent",
                agentId: next.slice(AGENT_PREFIX.length),
              });
              return;
            }
            const providerId = next.slice(PROVIDER_PREFIX.length);
            setTextRoute({
              kind: "provider",
              providerId,
              modelId: firstModel(providerId, "text", lists),
            });
          }}
          value={textValue}
        >
          <SelectTrigger aria-label="Text provider" className="w-52" size="sm">
            <SelectValue>{textLabel}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {textProviders.map((entry) => (
              <SelectItem
                key={entry.id}
                value={`${PROVIDER_PREFIX}${entry.id}`}
              >
                {entry.label}
              </SelectItem>
            ))}
            {acpAgents.map((agent) => (
              <SelectItem key={agent.id} value={`${AGENT_PREFIX}${agent.id}`}>
                Agent: {agent.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {text.kind === "provider" && (
          <ModelSelect
            capability="text"
            onChange={(modelId) =>
              setTextRoute({
                kind: "provider",
                providerId: text.providerId,
                modelId,
              })
            }
            providerId={text.providerId}
            value={text.modelId}
          />
        )}
      </RouteRow>
      <RouteRow description="Image generation and AI edits." title="Images">
        <Select
          onValueChange={(next) => {
            if (typeof next === "string" && next) {
              setImageRoute({
                kind: "provider",
                providerId: next,
                modelId: firstModel(next, "image", lists),
              });
            }
          }}
          value={images.providerId}
        >
          <SelectTrigger aria-label="Image provider" className="w-52" size="sm">
            <SelectValue>
              {providerLabel(images.providerId, isReady(images.providerId))}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {imageProviders.map((entry) => (
              <SelectItem key={entry.id} value={entry.id}>
                {entry.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <ModelSelect
          capability="image"
          onChange={(modelId) =>
            setImageRoute({
              kind: "provider",
              providerId: images.providerId,
              modelId,
            })
          }
          providerId={images.providerId}
          value={images.modelId}
        />
      </RouteRow>
      <RouteRow
        description="Smart image search. Changing it indexes your projects again."
        title="Search"
      >
        <Select
          onValueChange={async (next) => {
            if (typeof next !== "string") {
              return;
            }
            if (next === "auto" || next === "local") {
              await setEmbeddingRoute({ kind: next });
            } else {
              const providerId = next.slice(PROVIDER_PREFIX.length);
              await setEmbeddingRoute({
                kind: "provider",
                providerId,
                modelId: firstModel(providerId, "embeddings", lists),
              });
            }
            await purgeOtherVectors().catch(() => undefined);
          }}
          value={searchValue}
        >
          <SelectTrigger
            aria-label="Search provider"
            className="w-52"
            size="sm"
          >
            <SelectValue>{searchLabel}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">Automatic</SelectItem>
            {localEmbeddings && (
              <SelectItem value="local">On this device</SelectItem>
            )}
            {searchProviders.map((entry) => (
              <SelectItem
                key={entry.id}
                value={`${PROVIDER_PREFIX}${entry.id}`}
              >
                {entry.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {embeddings.kind === "provider" && (
          <ModelSelect
            capability="embeddings"
            onChange={async (modelId) => {
              await setEmbeddingRoute({
                kind: "provider",
                providerId: embeddings.providerId,
                modelId,
              });
              await purgeOtherVectors().catch(() => undefined);
            }}
            providerId={embeddings.providerId}
            value={embeddings.modelId}
          />
        )}
      </RouteRow>
      <RouteRow
        description="The assistant that runs on an API key provider and controls Backstage with its tools. Pick it in the chat panel."
        title="Backstage agent"
      >
        <Select
          onValueChange={(next) => {
            if (typeof next === "string" && next) {
              const ref: ProviderModelRef = {
                providerId: next,
                modelId: firstModel(next, "tools", lists),
              };
              setAgentModel(ref);
            }
          }}
          value={settings.agentModel?.providerId ?? ""}
        >
          <SelectTrigger
            aria-label="Backstage agent provider"
            className="w-52"
            size="sm"
          >
            <SelectValue>
              {settings.agentModel
                ? providerLabel(
                    settings.agentModel.providerId,
                    isReady(settings.agentModel.providerId)
                  )
                : "Pick a provider"}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {agentProviders.length === 0 ? (
              <SelectItem disabled value="none">
                Add a provider key first
              </SelectItem>
            ) : (
              agentProviders.map((entry) => (
                <SelectItem key={entry.id} value={entry.id}>
                  {entry.label}
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
        {settings.agentModel && (
          <ModelSelect
            capability="tools"
            onChange={(modelId) => {
              if (settings.agentModel) {
                setAgentModel({
                  providerId: settings.agentModel.providerId,
                  modelId,
                });
              }
            }}
            providerId={settings.agentModel.providerId}
            value={settings.agentModel.modelId}
          />
        )}
      </RouteRow>
    </Frame>
  );
}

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
            setDialogProvider(null);
          }
        }}
        open={dialogProvider !== null}
        provider={dialogProvider}
      />
    </div>
  );
}
