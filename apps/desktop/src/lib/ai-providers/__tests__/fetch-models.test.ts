import { describe, expect, test } from "bun:test";
import { getProvider, type ProviderDefinition } from "../catalog";
import { buildListRequest, listProviderModels } from "../fetch-models";

const SECRET = "sk-secret-value-never-in-urls";

const provider = (id: string): ProviderDefinition => {
  const entry = getProvider(id);
  if (!entry) {
    throw new Error(`missing provider ${id}`);
  }
  return entry;
};

const connection = (id: string, apiKey: string | null = SECRET) => ({
  provider: provider(id),
  baseUrl: provider(id).baseUrl,
  apiKey,
});

interface Recorded {
  headers: Record<string, string>;
  url: string;
}

/** A fake fetch that answers from a queue and records every request. */
const fakeFetch = (answers: (Response | Error)[]) => {
  const requests: Recorded[] = [];
  const impl = ((input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({
      url: String(input),
      headers: (init?.headers ?? {}) as Record<string, string>,
    });
    const next = answers.shift();
    if (!next) {
      return Promise.reject(new Error("no more answers"));
    }
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  }) as typeof fetch;
  return { impl, requests };
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("model list requests", () => {
  test("each provider puts the key in its own header and never in the URL", () => {
    const cases: [string, string][] = [
      ["anthropic", "x-api-key"],
      ["google", "x-goog-api-key"],
      ["openai", "Authorization"],
      ["mistral", "Authorization"],
      ["groq", "Authorization"],
    ];
    for (const [id, header] of cases) {
      const request = buildListRequest(connection(id));
      expect(request).not.toBeNull();
      expect(request?.url.includes(SECRET)).toBe(false);
      expect(JSON.stringify(request?.headers)).toContain(SECRET);
      expect(Object.keys(request?.headers ?? {})).toContain(header);
    }
    expect(buildListRequest(connection("anthropic"))?.headers).toMatchObject({
      "anthropic-version": "2023-06-01",
    });
  });

  test("OpenRouter's public list is read without sending the key", () => {
    const request = buildListRequest(connection("openrouter"));
    expect(request?.url).toBe("https://openrouter.ai/api/v1/models");
    expect(JSON.stringify(request?.headers)).not.toContain(SECRET);
  });

  test("paging cursors go into the query string", () => {
    expect(buildListRequest(connection("anthropic"), "claude-x")?.url).toBe(
      "https://api.anthropic.com/v1/models?limit=1000&after_id=claude-x"
    );
    expect(buildListRequest(connection("google"), "tok")?.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&pageToken=tok"
    );
  });

  test("providers without a list endpoint make no request", () => {
    expect(buildListRequest(connection("perplexity"))).toBeNull();
    expect(buildListRequest(connection("bedrock"))).toBeNull();
  });
});

describe("listing models", () => {
  test("Anthropic pages are followed until has_more is false", async () => {
    const { impl, requests } = fakeFetch([
      json({
        data: [{ id: "claude-a", display_name: "Claude A" }],
        has_more: true,
        last_id: "claude-a",
      }),
      json({
        data: [{ id: "claude-b", display_name: "Claude B" }],
        has_more: false,
        last_id: "claude-b",
      }),
    ]);
    const result = await listProviderModels(connection("anthropic"), impl);
    expect(result.source).toBe("live");
    expect(result.models.map((entry) => entry.id)).toEqual([
      "claude-a",
      "claude-b",
    ]);
    expect(requests).toHaveLength(2);
    expect(requests[1].url).toContain("after_id=claude-a");
  });

  test("a refused key falls back to the catalog list and says why, without the key", async () => {
    const { impl } = fakeFetch([json({ error: { message: "bad key" } }, 401)]);
    const result = await listProviderModels(connection("openai"), impl);
    expect(result.source).toBe("static");
    expect(result.models).toEqual(provider("openai").staticModels);
    expect(result.error).toBe("The provider refused the key.");
    expect(JSON.stringify(result)).not.toContain(SECRET);
  });

  test("a local app that is not running is named in the message", async () => {
    const { impl } = fakeFetch([new TypeError("connection refused")]);
    const result = await listProviderModels(connection("ollama", null), impl);
    expect(result.source).toBe("static");
    expect(result.error).toBe("Ollama is not running on this computer.");
  });

  test("a body that is not JSON is reported, not thrown", async () => {
    const { impl } = fakeFetch([new Response("<html>", { status: 200 })]);
    const result = await listProviderModels(connection("groq"), impl);
    expect(result.source).toBe("static");
    expect(result.error).toContain("cannot read");
  });

  test("rate limits get their own message", async () => {
    const { impl } = fakeFetch([json({}, 429)]);
    const result = await listProviderModels(connection("xai"), impl);
    expect(result.error).toContain("rate limiting");
  });

  test("a provider with a static list never calls fetch", async () => {
    const { impl, requests } = fakeFetch([]);
    const result = await listProviderModels(connection("perplexity"), impl);
    expect(requests).toEqual([]);
    expect(result.source).toBe("static");
    expect(result.models.map((entry) => entry.id)).toContain("sonar");
  });

  test("a provider that pages forever is stopped after ten pages", async () => {
    const page = () =>
      json({
        models: [
          { name: "models/x", supportedGenerationMethods: ["generateContent"] },
        ],
        nextPageToken: "again",
      });
    const { impl, requests } = fakeFetch(Array.from({ length: 20 }, page));
    const result = await listProviderModels(connection("google"), impl);
    expect(requests).toHaveLength(10);
    expect(result.source).toBe("live");
  });
});
