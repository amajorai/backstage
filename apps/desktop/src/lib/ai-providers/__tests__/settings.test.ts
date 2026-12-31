import { describe, expect, test } from "bun:test";
import {
  AI_SETTINGS_SCHEMA_VERSION,
  DEFAULT_IMAGE_ROUTE,
  DEFAULT_TEXT_ROUTE,
  defaultAiSettings,
  migrateAiSettings,
} from "../settings";

const noAgent = { acpTextGenAgentId: null };

describe("AI settings migration", () => {
  test("nothing stored keeps Gemini for every feature (existing users need no action)", () => {
    const settings = migrateAiSettings(undefined, noAgent);
    expect(settings.schemaVersion).toBe(AI_SETTINGS_SCHEMA_VERSION);
    expect(settings.routing.text).toEqual(DEFAULT_TEXT_ROUTE);
    expect(settings.routing.images).toEqual(DEFAULT_IMAGE_ROUTE);
    expect(settings.routing.embeddings).toEqual({ kind: "auto" });
    expect(settings.chat).toEqual({ kind: "acp" });
    expect(settings.agentModel).toBeNull();
    expect(settings.endpoints).toEqual({});
  });

  test("a user whose Active agent was an ACP agent keeps it for text", () => {
    const settings = migrateAiSettings(undefined, {
      acpTextGenAgentId: "agent-1",
    });
    expect(settings.routing.text).toEqual({
      kind: "agent",
      agentId: "agent-1",
    });
    expect(settings.routing.images).toEqual(DEFAULT_IMAGE_ROUTE);
  });

  test("v1 data is read as stored and the old agent setting is ignored", () => {
    const stored = {
      schemaVersion: 1,
      routing: {
        text: { kind: "provider", providerId: "openai", modelId: "gpt-5" },
        images: {
          kind: "provider",
          providerId: "xai",
          modelId: "grok-2-image",
        },
        embeddings: {
          kind: "provider",
          providerId: "openai",
          modelId: "text-embedding-3-small",
        },
      },
      chat: { kind: "backstage" },
      agentModel: { providerId: "anthropic", modelId: "claude-sonnet-4-5" },
      endpoints: {
        azure: { resourceName: "  my-res  " },
        ollama: { baseUrl: "http://localhost:11434/v1" },
      },
    } as const;
    const settings = migrateAiSettings(stored, { acpTextGenAgentId: "x" });
    expect(settings.routing.text).toEqual(stored.routing.text);
    expect(settings.routing.images).toEqual(stored.routing.images);
    expect(settings.routing.embeddings).toEqual(stored.routing.embeddings);
    expect(settings.chat).toEqual({ kind: "backstage" });
    expect(settings.agentModel).toEqual(stored.agentModel);
    expect(settings.endpoints).toEqual({
      azure: { resourceName: "my-res" },
      ollama: { baseUrl: "http://localhost:11434/v1" },
    });
  });

  test("invalid values fall back to the defaults that match the old behavior", () => {
    const settings = migrateAiSettings(
      {
        schemaVersion: 1,
        routing: {
          text: {
            kind: "provider",
            providerId: "not-a-provider",
            modelId: "x",
          },
          images: { kind: "provider", providerId: "openai", modelId: 5 },
          embeddings: { kind: "something-new" },
        },
        chat: "backstage",
        agentModel: { providerId: "openai" },
        endpoints: { azure: { resourceName: "" }, bedrock: "us-east-1" },
      },
      noAgent
    );
    expect(settings.routing.text).toEqual(DEFAULT_TEXT_ROUTE);
    expect(settings.routing.images).toEqual(DEFAULT_IMAGE_ROUTE);
    expect(settings.routing.embeddings).toEqual({ kind: "auto" });
    expect(settings.chat).toEqual({ kind: "acp" });
    expect(settings.agentModel).toBeNull();
    expect(settings.endpoints).toEqual({});
  });

  test("a picked provider without a model yet is still picked after a restart", () => {
    const picked = { kind: "provider", modelId: "" } as const;
    const before = defaultAiSettings();
    before.routing = {
      text: { ...picked, providerId: "azure" },
      images: { ...picked, providerId: "custom" },
      embeddings: { ...picked, providerId: "ollama" },
    };
    const stored = JSON.parse(JSON.stringify(before));
    expect(migrateAiSettings(stored, noAgent).routing).toEqual(before.routing);
  });

  test("fields from a newer app survive a round trip through this version", () => {
    const stored = {
      schemaVersion: 2,
      futureFlag: true,
      routing: {
        text: { kind: "agent", agentId: "a" },
        video: { kind: "provider", providerId: "google", modelId: "veo" },
      },
      endpoints: { vertex: { project: "p" } },
    };
    const settings = migrateAiSettings(stored, noAgent) as unknown as Record<
      string,
      unknown
    > & {
      routing: Record<string, unknown>;
      endpoints: Record<string, unknown>;
    };
    expect(settings.schemaVersion).toBe(2);
    expect(settings.futureFlag).toBe(true);
    expect(settings.routing.video).toEqual(stored.routing.video);
    expect(settings.endpoints.vertex).toEqual({ project: "p" });
  });

  test("migrating twice gives the same result", () => {
    const once = migrateAiSettings(undefined, { acpTextGenAgentId: "a" });
    const twice = migrateAiSettings(JSON.parse(JSON.stringify(once)), noAgent);
    expect(twice).toEqual(once);
  });

  test("defaults are fresh objects each time", () => {
    const first = defaultAiSettings();
    first.routing.text = { kind: "agent", agentId: "changed" };
    expect(defaultAiSettings().routing.text).toEqual(DEFAULT_TEXT_ROUTE);
  });
});
