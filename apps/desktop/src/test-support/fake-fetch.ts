/**
 * A stand-in for `globalThis.fetch` for tests of code that calls a plain HTTP
 * API (GitHub releases, SVGL, the YouTube Data and Analytics APIs). A test
 * sets `respond`, which gets every request and returns a `Response`; requests
 * are recorded with their URL, method, headers and body. Without a `respond`
 * every request fails, so a test never reaches the network. The earlier
 * `fetch` comes back after the file.
 *
 * How it differs from the Gemini fake (`fake-gemini.ts`). That one answers only the Gemini
 * SDK's `generateContent` and `embedContent` routes and builds their reply
 * bodies; this one knows no API and leaves every reply to the test. Use
 * fake-gemini for Gemini and this one for any other host.
 */
import { afterAll } from "bun:test";

export interface FetchRequest {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  init: RequestInit;
}

export interface FakeFetch {
  requests: FetchRequest[];
  respond: ((request: FetchRequest) => Response | Promise<Response>) | null;
  /** Forgets the requests and the responder. */
  reset(): void;
}

/** A JSON response with the given status. */
export const jsonResponse = (body: unknown, status = 200): Response =>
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

const headersOf = (init: RequestInit): Record<string, string> =>
  Object.fromEntries(new Headers(init.headers).entries());

export function installFakeFetch(): FakeFetch {
  const fake: FakeFetch = {
    requests: [],
    respond: null,
    reset: () => {
      fake.requests = [];
      fake.respond = null;
    },
  };
  const earlierFetch = globalThis.fetch;
  const fakeFetch = (input: unknown, init: RequestInit = {}) => {
    const request: FetchRequest = {
      url: new URL(urlOf(input)),
      method: init.method ?? "GET",
      headers: headersOf(init),
      body: init.body ?? null,
      init,
    };
    fake.requests.push(request);
    if (!fake.respond) {
      return Promise.reject(new Error(`fake-fetch refuses ${request.url}`));
    }
    return Promise.resolve(fake.respond(request));
  };
  globalThis.fetch = fakeFetch as typeof fetch;
  afterAll(() => {
    globalThis.fetch = earlierFetch;
  });
  return fake;
}
