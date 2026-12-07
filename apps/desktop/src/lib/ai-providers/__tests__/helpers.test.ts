import { describe, expect, test } from "bun:test";
import {
  AGENT_PRESETS,
  presetForAgent,
  upgradedAdapterArgs,
} from "../agent-presets";
import { getProvider } from "../catalog";
import { parseDataUrl, toDataUrl } from "../data-url";
import {
  checkVectorSize,
  dimensionOptions,
  EmbeddingSizeError,
  SEARCH_EMBEDDING_PROVIDERS,
  SEARCH_VECTOR_SIZE,
} from "../embeddings";
import { cleanTitle, extractJson, parseSlides, unquoteTitle } from "../parse";
import { imageStrategy, resolveBaseUrl } from "../sdk";

describe("parsing model answers", () => {
  test("slides are read from a fenced block, a bare block or plain JSON", () => {
    const slides = '[{"layers":[{"type":"text","name":"Title","x":0,"y":0}]}]';
    for (const answer of [
      `Here you go:\n\`\`\`json\n${slides}\n\`\`\`\nEnjoy`,
      `\`\`\`\n${slides}\n\`\`\``,
      `  ${slides}  `,
    ]) {
      expect(parseSlides(answer)).toEqual([
        { layers: [{ type: "text", name: "Title", x: 0, y: 0 }] },
      ]);
    }
    expect(extractJson("no fence")).toBe("no fence");
  });

  test("entries without layers are dropped, bad answers give readable errors", () => {
    expect(parseSlides('[{"layers":[]},{"title":"x"},null,3]')).toEqual([
      { layers: [] },
    ]);
    expect(() => parseSlides("")).toThrow("no slides");
    expect(() => parseSlides("not json")).toThrow("not valid slide data");
    expect(() => parseSlides('{"layers":[]}')).toThrow("not a list");
  });

  test("titles keep the first line, lose quotes and stop at 60 characters", () => {
    expect(cleanTitle('\n  "Cozy Cabin at Dusk"\nExtra line')).toBe(
      "Cozy Cabin at Dusk"
    );
    expect(cleanTitle("“Quoted”")).toBe("Quoted");
    expect(cleanTitle("x".repeat(80))).toHaveLength(60);
    expect(cleanTitle("   \n  ")).toBe("");
  });
});

describe("extractJson", () => {
  test.each([
    ["```json\n[1]\n```", "[1]"],
    ["Here:\n```\n[2]\n```\nDone", "[2]"],
    ["```JSON\r\n[3]\r\n```", "[3]"],
    ["```json [4]```", "[4]"],
    ["  [5]  ", "[5]"],
  ])("%j gives %s (CRLF and tags are regressions)", (text, json) => {
    expect(extractJson(text)).toBe(json);
  });
});

describe("unquoteTitle", () => {
  test.each([
    ['"Cats on a Plane"', "Cats on a Plane"],
    ["'Cats on a Plane'", "Cats on a Plane"],
    ["“Cats on a Plane”", "Cats on a Plane"],
    ["‘Cats’", "Cats"],
    ['  " Spaced "  ', "Spaced"],
    ["No quotes", "No quotes"],
    ['"', '"'],
  ])("%s becomes %s", (raw, title) => {
    expect(unquoteTitle(raw)).toBe(title);
  });

  test("an apostrophe at one end stays (regression)", () => {
    expect(unquoteTitle("'Til Dawn: A Night Drive")).toBe(
      "'Til Dawn: A Night Drive"
    );
    expect(unquoteTitle("Best of The Beatles'")).toBe("Best of The Beatles'");
    expect(unquoteTitle('"Quoted" and more')).toBe('"Quoted" and more');
    // The same rule through the title clean-up of auto rename.
    expect(cleanTitle("'Til Dawn: A Night Drive\nsecond line")).toBe(
      "'Til Dawn: A Night Drive"
    );
  });
});

describe("data URLs", () => {
  test("split into media type and base64, and join back", () => {
    const image = parseDataUrl("data:image/webp;base64,AAAA");
    expect(image).toEqual({ mediaType: "image/webp", base64: "AAAA" });
    expect(toDataUrl(image)).toBe("data:image/webp;base64,AAAA");
  });

  test("bare base64 uses the fallback media type", () => {
    expect(parseDataUrl("AAAA", "image/jpeg")).toEqual({
      mediaType: "image/jpeg",
      base64: "AAAA",
    });
  });
});

describe("search embeddings", () => {
  test("only vectors of the index size are accepted", () => {
    const good = Array.from({ length: SEARCH_VECTOR_SIZE }, (_, i) => i / 768);
    expect(checkVectorSize(good)).toEqual(good);
    expect(() => checkVectorSize(new Array(1024).fill(0))).toThrow(
      EmbeddingSizeError
    );
    expect(() => checkVectorSize([])).toThrow("returns 0 numbers");
  });

  test("every provider offered for search can be asked for 768 numbers", () => {
    for (const providerId of SEARCH_EMBEDDING_PROVIDERS) {
      expect(getProvider(providerId)?.capabilities).toContain("embeddings");
      const sizes = Object.values(dimensionOptions(providerId)).flatMap(
        (options) => Object.values(options)
      );
      expect(sizes.length).toBeGreaterThan(0);
      expect(sizes.every((size) => size === SEARCH_VECTOR_SIZE)).toBe(true);
    }
    expect(SEARCH_EMBEDDING_PROVIDERS).not.toContain("mistral");
    expect(SEARCH_EMBEDDING_PROVIDERS).not.toContain("bedrock");
  });
});

describe("provider endpoints", () => {
  const provider = (id: string) => {
    const entry = getProvider(id);
    if (!entry) {
      throw new Error(id);
    }
    return entry;
  };

  test("Azure, Bedrock and custom need their setting; others use the catalog URL", () => {
    expect(resolveBaseUrl(provider("azure"), {})).toBeNull();
    expect(
      resolveBaseUrl(provider("azure"), { azure: { resourceName: "acme" } })
    ).toBe("https://acme.openai.azure.com/openai");
    expect(
      resolveBaseUrl(provider("bedrock"), { bedrock: { region: "eu-west-1" } })
    ).toBe("https://bedrock-runtime.eu-west-1.amazonaws.com");
    expect(resolveBaseUrl(provider("custom"), {})).toBeNull();
    expect(
      resolveBaseUrl(provider("custom"), {
        custom: { baseUrl: "https://llm.example.com/v1//" },
      })
    ).toBe("https://llm.example.com/v1");
    expect(resolveBaseUrl(provider("groq"), {})).toBe(
      "https://api.groq.com/openai/v1"
    );
    expect(resolveBaseUrl(provider("ollama"), {})).toBe(
      "http://localhost:11434/v1"
    );
  });

  test("Gemini image models answer a chat call; Imagen and others use an image endpoint", () => {
    expect(imageStrategy("google", "gemini-2.5-flash-image")).toBe(
      "language-files"
    );
    expect(imageStrategy("google", "imagen-4.0-generate-001")).toBe(
      "image-model"
    );
    expect(imageStrategy("openai", "gpt-image-1")).toBe("image-model");
    expect(imageStrategy("openrouter", "google/gemini-2.5-flash-image")).toBe(
      "image-model"
    );
  });
});

describe("ACP presets", () => {
  test("every preset has a command, docs and a sign-in note, and names are unique", () => {
    const names = AGENT_PRESETS.map((preset) => preset.name);
    expect(new Set(names).size).toBe(names.length);
    for (const preset of AGENT_PRESETS) {
      expect(preset.command.length).toBeGreaterThan(0);
      expect(preset.docsUrl.startsWith("https://")).toBe(true);
      expect(preset.signIn.length).toBeGreaterThan(0);
      expect(upgradedAdapterArgs(preset.args)).toBeNull();
    }
  });

  test("the Claude Code and Codex presets can take Backstage's key, no other preset can", () => {
    const withKey = AGENT_PRESETS.filter((preset) => preset.apiKeyProvider).map(
      (preset) => [preset.name, preset.apiKeyProvider]
    );
    expect(withKey).toEqual([
      ["Claude Code", "anthropic"],
      ["OpenAI Codex", "openai"],
    ]);
  });

  test("agents saved with the renamed Zed adapters can be moved to the current ones", () => {
    expect(
      upgradedAdapterArgs(["-y", "@zed-industries/claude-code-acp"])
    ).toEqual(["-y", "@agentclientprotocol/claude-agent-acp"]);
    expect(upgradedAdapterArgs(["-y", "@zed-industries/codex-acp"])).toEqual([
      "-y",
      "@agentclientprotocol/codex-acp",
    ]);
    expect(upgradedAdapterArgs(["--experimental-acp"])).toBeNull();
  });

  test("a saved agent is matched to its preset by command and arguments", () => {
    expect(presetForAgent({ command: "copilot", args: ["--acp"] })?.name).toBe(
      "GitHub Copilot CLI"
    );
    expect(presetForAgent({ command: "copilot", args: [] })).toBeUndefined();
  });
});
