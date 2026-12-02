// TEMPORARY harness stub for Security's provider-fetch.ts (not on this branch).
// Answers model list calls with canned lists. URL params:
//   bad=openai        401 for these providers (or for any typed key "bad")
//   ollama=up|down    lmstudio=up|down
//   slow=anthropic    never answers for these (testing state)
const params = new URLSearchParams(window.location.search);
const list = (name: string): string[] =>
  (params.get(name) ?? "").split(",").filter(Boolean);

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const openai = (ids: string[]) => ({ data: ids.map((id) => ({ id })) });

const BY_HOST: Record<string, { id: string; body: () => unknown }> = {
  "api.anthropic.com": {
    id: "anthropic",
    body: () => ({
      data: [
        ["claude-opus-4-5", "Claude Opus 4.5"],
        ["claude-sonnet-4-5", "Claude Sonnet 4.5"],
        ["claude-haiku-4-5", "Claude Haiku 4.5"],
        ["claude-opus-4-1", "Claude Opus 4.1"],
        ["claude-sonnet-4", "Claude Sonnet 4"],
      ].map(([id, display_name]) => ({ id, display_name, type: "model" })),
    }),
  },
  "api.openai.com": {
    id: "openai",
    body: () =>
      openai([
        "gpt-5",
        "gpt-5-mini",
        "gpt-5-nano",
        "gpt-4.1",
        "gpt-4.1-mini",
        "gpt-image-1",
        "text-embedding-3-small",
        "text-embedding-3-large",
      ]),
  },
  "openrouter.ai": {
    id: "openrouter",
    body: () => ({
      data: [
        ["openrouter/auto", "Auto router", ["text"]],
        ["anthropic/claude-sonnet-4.5", "Anthropic: Claude Sonnet 4.5", ["text"]],
        ["openai/gpt-5-mini", "OpenAI: GPT-5 Mini", ["text"]],
        ["google/gemini-2.5-pro", "Google: Gemini 2.5 Pro", ["text"]],
        [
          "meta-llama/llama-4-maverick-17b-128e-instruct",
          "Meta: Llama 4 Maverick 17B 128E Instruct",
          ["text"],
        ],
        ["deepseek/deepseek-chat-v3.1", "DeepSeek: DeepSeek V3.1", ["text"]],
        ["qwen/qwen3-coder-480b-a35b-instruct", "Qwen: Qwen3 Coder 480B A35B", ["text"]],
        ["mistralai/mistral-medium-3.1", "Mistral: Mistral Medium 3.1", ["text"]],
        ["x-ai/grok-4-fast", "xAI: Grok 4 Fast", ["text"]],
        ["moonshotai/kimi-k2-0905", "MoonshotAI: Kimi K2 0905", ["text"]],
        ["google/gemini-2.5-flash-image", "Google: Gemini 2.5 Flash Image", ["image", "text"]],
      ].map(([id, name, output]) => ({
        id,
        name,
        context_length: 200_000,
        architecture: { input_modalities: ["text", "image"], output_modalities: output },
        supported_parameters: ["tools"],
      })),
    }),
  },
  "localhost:11434": {
    id: "ollama",
    body: () =>
      openai(["llama3.2:latest", "qwen2.5:14b", "gemma3:12b", "nomic-embed-text:latest"]),
  },
  "localhost:1234": {
    id: "lmstudio",
    body: () => openai(["qwen/qwen3-8b", "google/gemma-3-12b"]),
  },
};

export const providerFetch: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  const entry = BY_HOST[url.host];
  const headers = (init?.headers ?? {}) as Record<string, string>;
  const sentKey =
    headers.Authorization ?? headers["x-api-key"] ?? headers["x-goog-api-key"] ?? "";
  if (entry && list("slow").includes(entry.id)) {
    await new Promise(() => undefined);
  }
  if (entry?.id === "ollama" || entry?.id === "lmstudio") {
    if (params.get(entry.id) !== "up") {
      throw new TypeError("connection refused");
    }
    return json(entry.body());
  }
  if ((entry && list("bad").includes(entry.id)) || sentKey.includes("bad")) {
    return json({ error: "invalid key" }, 401);
  }
  if (!entry) {
    return json(openai([]));
  }
  return json(entry.body());
};

export const allowCustomEndpoint = async (
  _baseUrl: string
): Promise<{ ok: true } | { ok: false; reason: string }> => ({ ok: true });
