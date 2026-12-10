import { Frame, FrameHeader, FramePanel } from "@repo/ui/frame";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { useCallback } from "react";
import { sileo } from "sileo";
import { ModelSelect } from "@/components/settings/ai-model-select";
import {
  getProvider,
  PROVIDERS,
  type ProviderCapability,
} from "@/lib/ai-providers/catalog";
import { SEARCH_EMBEDDING_PROVIDERS } from "@/lib/ai-providers/embeddings";
import { modelsWith } from "@/lib/ai-providers/model-lists";
import { defaultModelFor } from "@/lib/ai-providers/routing";
import type { ProviderModelRef } from "@/lib/ai-providers/settings";
import { messageOf } from "@/lib/error-message";
import { RELEASE_FEATURES } from "@/lib/release-features";
import { useAiSettingsStore } from "@/stores/use-ai-settings-store";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import {
  modelsForProvider,
  useProviderModelsStore,
} from "@/stores/use-provider-models-store";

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

/** Names only the text features this build ships. */
const TEXT_ROUTE_DESCRIPTION = [
  RELEASE_FEATURES.carouselGenerator
    ? "Carousel copy, auto rename and prompts."
    : "Auto rename and prompts.",
  RELEASE_FEATURES.assistant
    ? "An agent uses your Claude, ChatGPT or other subscription through its CLI."
    : "",
]
  .filter(Boolean)
  .join(" ");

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

export function FeatureRouting({
  localEmbeddings,
}: {
  localEmbeddings: boolean;
}) {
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

  /**
   * Changing the search model makes old vectors useless: purge them, then
   * index the gallery again with the new model, or say why it cannot.
   */
  const purgeOtherVectors = useCallback(async () => {
    if (!semanticSearchEnabled) {
      return;
    }
    const [
      { getActiveEmbeddingModelVersion },
      { clearEmbeddingsOtherModel },
      { indexMissingProjects, searchNotReadyReason },
    ] = await Promise.all([
      import("@/lib/embedding-provider"),
      import("@/lib/semantic-search"),
      import("@/lib/semantic-index"),
    ]);
    await clearEmbeddingsOtherModel(await getActiveEmbeddingModelVersion());
    const notReady = await searchNotReadyReason();
    if (notReady) {
      sileo.warning({
        title: "Search cannot index your projects yet",
        description: notReady,
      });
      return;
    }
    sileo.info({ title: "Indexing your projects with the new model" });
    indexMissingProjects().catch((error) => {
      sileo.error({
        title: "Could not index your projects",
        description: messageOf(error),
      });
    });
  }, [semanticSearchEnabled]);

  const afterSearchRouteChange = () =>
    purgeOtherVectors().catch((error) => {
      sileo.error({
        title: "Could not update the search index",
        description: messageOf(error),
      });
    });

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

  // ACP agents belong to the assistant. Without it only an agent the text
  // route already uses is listed, so that choice still shows and can be
  // changed.
  const textAgents = RELEASE_FEATURES.assistant
    ? acpAgents
    : acpAgents.filter(
        (agent) => text.kind === "agent" && agent.id === text.agentId
      );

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
      <RouteRow description={TEXT_ROUTE_DESCRIPTION} title="Text">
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
            {textAgents.map((agent) => (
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
      {RELEASE_FEATURES.semanticSearch && (
        <RouteRow
          description="Search by description. Changing it indexes your projects again."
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
              await afterSearchRouteChange();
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
                await afterSearchRouteChange();
              }}
              providerId={embeddings.providerId}
              value={embeddings.modelId}
            />
          )}
        </RouteRow>
      )}
      {RELEASE_FEATURES.assistant && (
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
      )}
    </Frame>
  );
}
