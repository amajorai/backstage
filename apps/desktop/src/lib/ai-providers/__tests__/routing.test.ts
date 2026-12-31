import { describe, expect, test } from "bun:test";
import {
  adoptProvider,
  defaultModelFor,
  embeddingModelVersion,
  LEGACY_GEMINI_EMBEDDING,
  type RouteContext,
  resolveEmbeddingRoute,
  resolveImageRoute,
  resolveTextRoute,
} from "../routing";
import {
  DEFAULT_IMAGE_ROUTE,
  DEFAULT_TEXT_ROUTE,
  defaultAiSettings,
} from "../settings";

const context = (
  readyIds: string[],
  extra: Partial<RouteContext> = {}
): RouteContext => ({
  agentIds: [],
  ready: (providerId) => readyIds.includes(providerId),
  ...extra,
});

describe("text routing", () => {
  test("a ready provider is used as chosen", () => {
    const result = resolveTextRoute(
      { kind: "provider", providerId: "openai", modelId: "gpt-5-mini" },
      context(["openai", "google"])
    );
    expect(result).toEqual({
      ok: true,
      value: { kind: "provider", providerId: "openai", modelId: "gpt-5-mini" },
      fellBack: false,
    });
  });

  test("a provider without a key falls back to Gemini when a Gemini key exists", () => {
    const result = resolveTextRoute(
      { kind: "provider", providerId: "anthropic", modelId: "claude-x" },
      context(["google"])
    );
    expect(result).toEqual({
      ok: true,
      value: {
        kind: "provider",
        providerId: DEFAULT_TEXT_ROUTE.providerId,
        modelId: DEFAULT_TEXT_ROUTE.modelId,
      },
      fellBack: true,
    });
  });

  test("without any usable provider the reason names the missing provider", () => {
    const result = resolveTextRoute(
      { kind: "provider", providerId: "anthropic", modelId: "claude-x" },
      context([])
    );
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toContain("Anthropic");
  });

  test("Gemini without a key does not fall back to itself", () => {
    const result = resolveTextRoute({ ...DEFAULT_TEXT_ROUTE }, context([]));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toContain("Google Gemini");
  });

  test("an agent route is used while the agent exists, even with no keys", () => {
    const result = resolveTextRoute(
      { kind: "agent", agentId: "a1" },
      context([], { agentIds: ["a1"] })
    );
    expect(result).toEqual({
      ok: true,
      value: { kind: "agent", agentId: "a1" },
      fellBack: false,
    });
  });

  test("a removed agent falls back to Gemini, or explains when it cannot", () => {
    const withGemini = resolveTextRoute(
      { kind: "agent", agentId: "gone" },
      context(["google"], { agentIds: ["other"] })
    );
    expect(withGemini.ok && withGemini.fellBack).toBe(true);
    expect(withGemini.ok && withGemini.value.kind).toBe("provider");

    const without = resolveTextRoute(
      { kind: "agent", agentId: "gone" },
      context([])
    );
    expect(without.ok).toBe(false);
    expect(!without.ok && without.reason).toContain("agent");
  });
});

describe("image routing", () => {
  test("falls back to the Gemini image default and reports it", () => {
    const result = resolveImageRoute(
      { kind: "provider", providerId: "xai", modelId: "grok-2-image" },
      context(["google"])
    );
    expect(result).toEqual({
      ok: true,
      value: {
        providerId: DEFAULT_IMAGE_ROUTE.providerId,
        modelId: DEFAULT_IMAGE_ROUTE.modelId,
      },
      fellBack: true,
    });
  });

  test("a ready image provider is not replaced", () => {
    const result = resolveImageRoute(
      { kind: "provider", providerId: "openai", modelId: "gpt-image-1" },
      context(["openai", "google"])
    );
    expect(result.ok && result.value).toEqual({
      providerId: "openai",
      modelId: "gpt-image-1",
    });
  });
});

describe("a picked provider without a model", () => {
  const picked = {
    kind: "provider",
    providerId: "azure",
    modelId: "",
  } as const;
  const both = context(["azure", "google"]);

  test("asks for a model instead of running on Gemini", () => {
    for (const result of [
      resolveTextRoute(picked, both),
      resolveImageRoute(picked, both),
      resolveEmbeddingRoute(picked, both),
    ]) {
      expect(result.ok).toBe(false);
      expect(!result.ok && result.reason).toContain(
        "Pick a model for Azure OpenAI"
      );
    }
  });
});

describe("search routing", () => {
  test("auto uses the local engine when the build has it", () => {
    expect(
      resolveEmbeddingRoute(
        { kind: "auto" },
        context(["google"], { localEmbeddings: true })
      )
    ).toEqual({ ok: true, value: { kind: "local" }, fellBack: false });
  });

  test("auto without the local engine keeps the old Gemini model", () => {
    const result = resolveEmbeddingRoute({ kind: "auto" }, context(["google"]));
    expect(result.ok && result.value).toEqual({
      kind: "provider",
      ...LEGACY_GEMINI_EMBEDDING,
    });
    expect(
      resolveEmbeddingRoute({ kind: "auto" }, context(["openai"])).ok
    ).toBe(false);
  });

  test("a chosen provider never falls back, because vectors would not match", () => {
    const result = resolveEmbeddingRoute(
      {
        kind: "provider",
        providerId: "openai",
        modelId: "text-embedding-3-small",
      },
      context(["google"], { localEmbeddings: true })
    );
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toContain("OpenAI");
  });

  test("local without the engine explains what to do", () => {
    const result = resolveEmbeddingRoute(
      { kind: "local" },
      context(["google"])
    );
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toContain("no local search engine");
  });

  test("vector labels keep the old Gemini label and separate every other model", () => {
    expect(embeddingModelVersion(LEGACY_GEMINI_EMBEDDING)).toBe(
      "text-embedding-004"
    );
    expect(
      embeddingModelVersion({
        providerId: "google",
        modelId: "gemini-embedding-001",
      })
    ).toBe("google:gemini-embedding-001");
    expect(
      embeddingModelVersion({
        providerId: "openai",
        modelId: "text-embedding-3-small",
      })
    ).not.toBe(
      embeddingModelVersion({
        providerId: "azure",
        modelId: "text-embedding-3-small",
      })
    );
  });
});

describe("adopting a newly added provider", () => {
  test("features that cannot run move to the new provider's default models", () => {
    const settings = defaultAiSettings();
    const next = adoptProvider(settings, "openai", (id) => id === "openai");
    expect(next.routing.text).toEqual({
      kind: "provider",
      providerId: "openai",
      modelId: defaultModelFor("openai", "text") ?? "",
    });
    expect(next.routing.images).toEqual({
      kind: "provider",
      providerId: "openai",
      modelId: "gpt-image-1",
    });
    expect(next.routing.embeddings).toEqual({ kind: "auto" });
  });

  test("working routes and agent routes stay as they are", () => {
    const settings = {
      ...defaultAiSettings(),
      routing: {
        ...defaultAiSettings().routing,
        text: { kind: "agent" as const, agentId: "claude" },
      },
    };
    const next = adoptProvider(
      settings,
      "openai",
      (id) => id === "openai" || id === "google"
    );
    expect(next.routing.text).toEqual({ kind: "agent", agentId: "claude" });
    expect(next.routing.images).toEqual(settings.routing.images);
  });

  test("a provider without image models leaves images alone", () => {
    const next = adoptProvider(
      defaultAiSettings(),
      "anthropic",
      (id) => id === "anthropic"
    );
    expect(
      next.routing.text.kind === "provider" && next.routing.text.providerId
    ).toBe("anthropic");
    expect(next.routing.images.providerId).toBe("google");
  });

  test("nothing changes while the new provider itself is not ready", () => {
    const settings = defaultAiSettings();
    expect(adoptProvider(settings, "openai", () => false)).toBe(settings);
  });
});
