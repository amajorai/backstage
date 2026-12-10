// Sends the page's own `fetch` calls for Hugging Face files through Rust
// (`hfFetch` in `hf-download.ts`). The window's CSP has no Hugging Face host,
// so code that fetches model files itself (the Uhm SDK, `desert-ant.ts`)
// would be blocked. Only GET and HEAD for an https Hugging Face URL are
// routed, with the caller's abort signal; every other request goes to the
// original `fetch` unchanged. Nothing is added to or read from the request:
// Rust sends a plain GET with no token of the page.

import { hfFetch, isHfUrl } from "@/lib/hf-download";

type FetchFn = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

type HfFetchFn = (
  url: string,
  init: { signal?: AbortSignal | null }
) => Promise<Response>;

const ROUTED_METHODS = new Set(["GET", "HEAD"]);

/** The functions this file made, so a second install changes nothing. */
const routed = new WeakSet<FetchFn>();

const urlOf = (input: RequestInfo | URL): string => {
  if (typeof input === "string") {
    return input;
  }
  return input instanceof URL ? input.href : input.url;
};

const asRequest = (input: RequestInfo | URL): Request | null =>
  typeof Request !== "undefined" && input instanceof Request ? input : null;

/** The headers and status of a Hugging Face answer, without its body. */
const headOnly = async (answer: Promise<Response>): Promise<Response> => {
  const response = await answer;
  await response.body?.cancel().catch(() => undefined);
  return new Response(null, {
    status: response.status,
    headers: response.headers,
  });
};

/** A `fetch` that sends Hugging Face GET and HEAD requests through `hf`. */
export function hfRoutedFetch(
  original: FetchFn,
  hf: HfFetchFn = hfFetch
): FetchFn {
  const route: FetchFn = (input, init) => {
    const request = asRequest(input);
    const url = urlOf(input);
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
    if (!(isHfUrl(url) && ROUTED_METHODS.has(method))) {
      return original(input, init);
    }
    const signal = init?.signal ?? request?.signal ?? null;
    const answer = hf(url, { signal });
    return method === "HEAD" ? headOnly(answer) : answer;
  };
  routed.add(route);
  return route;
}

/** Routes `target.fetch` (the global object) once; later calls do nothing. */
export function installHfFetchRoute(target: { fetch: FetchFn }): void {
  if (routed.has(target.fetch)) {
    return;
  }
  target.fetch = hfRoutedFetch(target.fetch.bind(target));
}
