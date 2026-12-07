// Text for built-in features (carousel copy, auto rename, prompts) on the
// provider and model chosen in Settings > AI, or through an ACP agent when
// the user picked "Use an agent" (how subscription users get these features).

import { generateText, type ModelMessage, stepCountIs, type ToolSet } from "ai";
import { acpPrompt } from "@/lib/acp-client";
import { loadAiSettings } from "@/stores/use-ai-settings-store";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { parseDataUrl } from "./data-url";
import { type ResolvedTextRoute, resolveTextRoute } from "./routing";
import { connectProvider, providerModels } from "./sdk";

export interface FeatureTextRequest {
  abortSignal?: AbortSignal;
  /** A data URL. Sent as an image part (providers) or as the ACP image. */
  image?: string;
  /** Tool loop steps when `tools` are given. */
  maxSteps?: number;
  prompt: string;
  system?: string;
  /** Only used on provider routes; agents bring their own tools. */
  tools?: ToolSet;
}

export class FeatureRouteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FeatureRouteError";
  }
}

/** The route text features take right now, after fallback. Throws when nothing can run. */
export const currentTextRoute = async (): Promise<ResolvedTextRoute> => {
  const { settings, isReady } = await loadAiSettings();
  const { acpAgents } = useAppSettingsStore.getState();
  const result = resolveTextRoute(settings.routing.text, {
    agentIds: acpAgents.map((agent) => agent.id),
    ready: isReady,
  });
  if (!result.ok) {
    throw new FeatureRouteError(result.reason);
  }
  return result.value;
};

/** Why text features cannot run right now, or null when they can. For a toast before starting work. */
export const textNotReadyReason = async (): Promise<string | null> => {
  try {
    await currentTextRoute();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};

const userMessage = (request: FeatureTextRequest): ModelMessage => {
  if (!request.image) {
    return { role: "user", content: request.prompt };
  }
  const image = parseDataUrl(request.image, "image/webp");
  return {
    role: "user",
    content: [
      { type: "image", image: image.base64, mediaType: image.mediaType },
      { type: "text", text: request.prompt },
    ],
  };
};

export const generateFeatureText = async (
  request: FeatureTextRequest
): Promise<string> => {
  const route = await currentTextRoute();

  if (route.kind === "agent") {
    const agent = useAppSettingsStore
      .getState()
      .acpAgents.find((entry) => entry.id === route.agentId);
    if (!agent) {
      throw new FeatureRouteError("The chosen agent is no longer set up.");
    }
    const prompt = request.system
      ? `${request.system}\n\n${request.prompt}`
      : request.prompt;
    const image = request.image
      ? parseDataUrl(request.image, "image/webp")
      : null;
    return await acpPrompt(agent, prompt, image?.base64, image?.mediaType);
  }

  const { settings } = await loadAiSettings();
  const connection = await connectProvider(
    route.providerId,
    settings.endpoints
  );
  const models = await providerModels(connection);
  const result = await generateText({
    model: models.language(route.modelId),
    system: request.system,
    messages: [userMessage(request)],
    tools: request.tools,
    stopWhen: request.tools ? stepCountIs(request.maxSteps ?? 6) : undefined,
    abortSignal: request.abortSignal,
  });
  return result.text;
};
