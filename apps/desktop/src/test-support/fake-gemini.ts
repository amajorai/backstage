/**
 * A stand-in for the Gemini HTTP API, for tests of code that calls it through
 * `@google/generative-ai` or `@google/genai`. Both SDKs post JSON to
 * `generativelanguage.googleapis.com/.../models/<model>:<method>`, so the fake
 * replaces `globalThis.fetch` and answers `generateContent` and
 * `embedContent` from the handlers a test sets.
 *
 * Every request is recorded with its model, method and parsed body. Requests
 * to any other host are refused, so a test never reaches the network. The
 * earlier `fetch` comes back after the file.
 */
import { afterAll } from "bun:test";

const GEMINI_URL = /\/models\/([^/:]+):(\w+)/;

export interface GeminiPart {
  inlineData?: { data: string; mimeType: string };
  text?: string;
}

export interface GeminiRequest {
  body: Record<string, unknown>;
  method: string;
  model: string;
}

export interface FakeGemini {
  /** The parts of the answer to a `generateContent` request. */
  generate: (request: GeminiRequest) => GeminiPart[];
  /** The vector of an `embedContent` request. */
  embed: (request: GeminiRequest) => number[];
  /** When set, every request answers with this HTTP status and no content. */
  failWith: number | null;
  requests: GeminiRequest[];
  /** Puts the default handlers back and forgets the requests. */
  reset(): void;
}

const defaultGenerate = (): GeminiPart[] => [{ text: "Generated text" }];
const defaultEmbed = (): number[] => [0.1, 0.2, 0.3];

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const urlOf = (input: unknown): string => {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  return (input as Request).url;
};

const bodyOf = async (input: unknown, init?: RequestInit) => {
  const raw =
    init?.body ?? (input instanceof Request ? await input.text() : null);
  return typeof raw === "string" && raw ? JSON.parse(raw) : {};
};

export function installFakeGemini(): FakeGemini {
  const gemini: FakeGemini = {
    generate: defaultGenerate,
    embed: defaultEmbed,
    failWith: null,
    requests: [],
    reset: () => {
      gemini.generate = defaultGenerate;
      gemini.embed = defaultEmbed;
      gemini.failWith = null;
      gemini.requests = [];
    },
  };
  const earlierFetch = globalThis.fetch;
  const fakeFetch = async (input: unknown, init?: RequestInit) => {
    const url = urlOf(input);
    const match = GEMINI_URL.exec(url);
    if (!(url.includes("generativelanguage.googleapis.com") && match)) {
      throw new Error(`fake-gemini refuses ${url}`);
    }
    const request: GeminiRequest = {
      model: match[1] ?? "",
      method: match[2] ?? "",
      body: await bodyOf(input, init),
    };
    gemini.requests.push(request);
    if (gemini.failWith !== null) {
      return json(gemini.failWith, {
        error: { code: gemini.failWith, message: "fake failure" },
      });
    }
    if (request.method === "embedContent") {
      return json(200, { embedding: { values: gemini.embed(request) } });
    }
    return json(200, {
      candidates: [
        {
          content: { role: "model", parts: gemini.generate(request) },
          finishReason: "STOP",
          index: 0,
        },
      ],
    });
  };
  globalThis.fetch = fakeFetch as typeof fetch;
  afterAll(() => {
    globalThis.fetch = earlierFetch;
  });
  return gemini;
}
