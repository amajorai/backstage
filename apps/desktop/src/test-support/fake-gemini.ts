/**
 * A stand-in for the Gemini HTTP API, for tests of code that calls it through
 * `@google/generative-ai`, `@google/genai` or the AI SDK. All of them post
 * JSON to `generativelanguage.googleapis.com/.../models/<model>:<method>`, so
 * the fake replaces `globalThis.fetch` and answers `generateContent`,
 * `embedContent` and `batchEmbedContents` from the handlers a test sets.
 *
 * AI SDK calls leave the app through `providerFetch`, whose requests are made
 * by Rust. Here the real `createProviderFetch` runs (allow list, header
 * rules) on a transport that hands the request to the same fake, so a
 * request to a host that is not allowed fails in these tests too.
 *
 * Every request is recorded with its model, method and parsed body. Requests
 * to any other host are refused, so a test never reaches the network. The
 * earlier `fetch` comes back after the file.
 */
import { afterAll, mock } from "bun:test";
import type {
  ProviderRequestPayload,
  ProviderTransport,
} from "@/lib/ai-providers/provider-fetch";

const GEMINI_URL = /\/models\/([^/:]+):(\w+)/;
const GEMINI_HOST = "generativelanguage.googleapis.com";

/** The host of a request URL, or "" when it does not parse. */
const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
};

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

/** The Rust side of `providerFetch`, answered by `fetchImpl`. */
const transportOn = (
  fetchImpl: (input: unknown, init?: RequestInit) => Promise<Response>
): ProviderTransport => {
  const bodies = new Map<string, Uint8Array | null>();
  return {
    send: async (request: ProviderRequestPayload) => {
      const response = await fetchImpl(request.url, {
        method: request.method,
        headers: request.headers,
        body: request.bodyText ?? undefined,
      });
      bodies.set(request.id, new Uint8Array(await response.arrayBuffer()));
      return {
        status: response.status,
        statusText: response.statusText,
        headers: [...response.headers],
      };
    },
    read: (id: string) => {
      const body = bodies.get(id) ?? null;
      bodies.set(id, null);
      if (body === null) {
        bodies.delete(id);
      }
      return Promise.resolve(body);
    },
    cancel: (id: string) => {
      bodies.delete(id);
      return Promise.resolve();
    },
  };
};

type FetchModule = typeof import("@/lib/ai-providers/provider-fetch");

/**
 * Makes `providerFetch` use `fetchImpl` while `active()` is true. Afterwards
 * calls go to the `providerFetch` that was there before (bun keeps a module
 * mock for the whole run).
 */
async function routeProviderFetch(
  fetchImpl: (input: unknown, init?: RequestInit) => Promise<Response>,
  active: () => boolean
): Promise<void> {
  const earlier: FetchModule = await import(
    "@/lib/ai-providers/provider-fetch"
  );
  const earlierFetch = earlier.providerFetch;
  let next = 0;
  const faked = earlier.createProviderFetch({
    transport: transportOn(fetchImpl),
    approvedCustomOrigin: () => Promise.resolve(null),
    newId: () => {
      next += 1;
      return `fake-gemini-${next}`;
    },
  });
  mock.module("@/lib/ai-providers/provider-fetch", () => ({
    ...earlier,
    providerFetch: ((input: RequestInfo | URL, init?: RequestInit) =>
      active()
        ? faked(input, init)
        : earlierFetch(input, init)) as typeof fetch,
  }));
}

export async function installFakeGemini(): Promise<FakeGemini> {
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
    if (!(hostOf(url) === GEMINI_HOST && match)) {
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
    if (request.method === "batchEmbedContents") {
      const count = (request.body.requests as unknown[] | undefined)?.length;
      return json(200, {
        embeddings: Array.from({ length: count ?? 1 }, () => ({
          values: gemini.embed(request),
        })),
      });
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
  let active = true;
  await routeProviderFetch(fakeFetch, () => active);
  afterAll(() => {
    active = false;
    globalThis.fetch = earlierFetch;
  });
  return gemini;
}
