import { describe, expect, test } from "bun:test";
import {
  getProvider,
  imageModelChoices,
  isProviderId,
  needsKey,
  PROVIDER_IDS,
  PROVIDERS,
  type ProviderId,
  providersWith,
} from "../catalog";

const CAPABILITIES = new Set([
  "text",
  "vision",
  "image",
  "embeddings",
  "tools",
]);
const LIST_KINDS = new Set([
  "openai",
  "anthropic",
  "google",
  "openrouter",
  "mistral",
  "together",
  "static",
]);
const LOCALHOST = /^http:\/\/localhost:\d+\/v1$/;

describe("provider catalog", () => {
  test("every id is listed once, and the id list and the entries agree", () => {
    const ids = PROVIDERS.map((provider) => provider.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual([...PROVIDER_IDS].sort());
  });

  test("covers every provider the orchestrator asked for", () => {
    const asked: ProviderId[] = [
      "anthropic",
      "openai",
      "google",
      "openrouter",
      "xai",
      "groq",
      "mistral",
      "deepseek",
      "togetherai",
      "fireworks",
      "cerebras",
      "perplexity",
      "moonshot",
      "nvidia",
      "azure",
      "bedrock",
      "custom",
      "ollama",
      "lmstudio",
    ];
    for (const id of asked) {
      expect(getProvider(id)?.id).toBe(id);
    }
  });

  test("cloud providers use https, local ones only localhost", () => {
    for (const provider of PROVIDERS) {
      if (provider.authKind === "local") {
        expect(provider.baseUrl).toMatch(LOCALHOST);
      } else if (provider.id !== "custom") {
        expect(provider.baseUrl.startsWith("https://")).toBe(true);
      }
      expect(provider.docsUrl.startsWith("https://")).toBe(true);
      if (provider.keyUrl) {
        expect(provider.keyUrl.startsWith("https://")).toBe(true);
      }
    }
  });

  test("providers that need a key say where to get one", () => {
    for (const provider of PROVIDERS.filter(needsKey)) {
      expect(provider.keyUrl).toBeDefined();
    }
    expect(needsKey(getProvider("custom") ?? PROVIDERS[0])).toBe(false);
    expect(needsKey(getProvider("ollama") ?? PROVIDERS[0])).toBe(false);
  });

  test("capabilities and list kinds are known values", () => {
    for (const provider of PROVIDERS) {
      expect(provider.capabilities.length).toBeGreaterThan(0);
      for (const capability of provider.capabilities) {
        expect(CAPABILITIES.has(capability)).toBe(true);
      }
      expect(LIST_KINDS.has(provider.modelList)).toBe(true);
    }
  });

  test("a fallback model never claims more than its provider can do", () => {
    for (const provider of PROVIDERS) {
      const ids = provider.staticModels.map((entry) => entry.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const entry of provider.staticModels) {
        expect(entry.id.trim()).toBe(entry.id);
        expect(entry.name.length).toBeGreaterThan(0);
        for (const capability of entry.capabilities) {
          expect(provider.capabilities).toContain(capability);
        }
      }
    }
  });

  test("a provider without a list endpoint has fallback models, unless the user names them", () => {
    for (const provider of PROVIDERS) {
      if (provider.modelList === "static" && provider.id !== "azure") {
        expect(provider.staticModels.length).toBeGreaterThan(0);
      }
    }
  });

  test("providers that need an endpoint describe the field", () => {
    expect(getProvider("azure")?.endpointField?.id).toBe("resourceName");
    expect(getProvider("bedrock")?.endpointField?.id).toBe("region");
    expect(getProvider("custom")?.endpointField?.id).toBe("baseUrl");
    for (const provider of PROVIDERS) {
      if (provider.endpointField) {
        expect(provider.endpointField.label.length).toBeGreaterThan(0);
        expect(provider.endpointField.help.length).toBeGreaterThan(0);
      }
    }
  });

  test("only the Anthropic and OpenAI keys can be handed to an agent", () => {
    const withEnv = PROVIDERS.filter((provider) => provider.agentEnvVar);
    expect(
      withEnv.map((provider) => [provider.id, provider.agentEnvVar])
    ).toEqual([
      ["anthropic", "ANTHROPIC_API_KEY"],
      ["openai", "OPENAI_API_KEY"],
    ]);
  });

  test("Gemini keeps the image models the image page offered before", () => {
    const google = getProvider("google");
    const imageIds = (google?.staticModels ?? [])
      .filter((entry) => entry.capabilities.includes("image"))
      .map((entry) => entry.id);
    expect(imageIds).toEqual([
      "gemini-3.1-flash-image-preview",
      "gemini-3-pro-image-preview",
      "gemini-2.5-flash-image",
    ]);
  });

  test("isProviderId accepts catalog ids only", () => {
    expect(isProviderId("openrouter")).toBe(true);
    expect(isProviderId("gemini")).toBe(false);
    expect(isProviderId("")).toBe(false);
    expect(isProviderId("../keys")).toBe(false);
  });

  test("providersWith filters by capability", () => {
    const imageIds = providersWith("image").map((provider) => provider.id);
    expect(imageIds).toContain("openai");
    expect(imageIds).toContain("xai");
    expect(imageIds).toContain("openrouter");
    expect(imageIds).not.toContain("anthropic");
  });

  test("imageModelChoices puts an unknown routed model first and keeps known ones", () => {
    expect(
      imageModelChoices("openai", "gpt-image-1").map((entry) => entry.value)
    ).toEqual(["gpt-image-1"]);
    expect(
      imageModelChoices("openai", "my-image-model").map((entry) => entry.value)
    ).toEqual(["my-image-model", "gpt-image-1"]);
    expect(imageModelChoices("unknown", "x")).toEqual([
      { value: "x", label: "x" },
    ]);
  });
});
