// The one way AI provider requests leave Backstage. `providerFetch` has the
// shape of `fetch`, but the request is made by Rust (`provider_http`), so
// it is not blocked by browser CORS, and only for hosts on the allow list:
// the official API hosts of the catalog, Ollama and LM Studio on this
// computer, and one custom endpoint the user allowed by hand.
//
// The allow list is checked twice: here (`provider-hosts.ts`, to fail early
// with a clear message) and in Rust (the check that counts). The two lists
// are compared by a test. How the custom endpoint becomes allowed is
// `custom-endpoint.ts`.
//
// No error of this file carries a URL path, a query, a header or a body:
// messages name the host and nothing else.

import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { approvedCustomOrigin } from "./custom-endpoint";
import { checkProviderUrl, type UrlVerdict } from "./provider-hosts";

const ALLOWED_METHODS: readonly string[] = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
];

/**
 * Headers a caller may not set. Rust sets the transport ones itself, and a
 * provider call has no business carrying a browser origin or cookies.
 */
const BLOCKED_REQUEST_HEADERS: ReadonlySet<string> = new Set([
  "accept-encoding",
  "connection",
  "content-length",
  "cookie",
  "host",
  "keep-alive",
  "origin",
  "proxy-authorization",
  "proxy-connection",
  "referer",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

/** Set by Rust from what it really sent back; a stale value would mislead `Response`. */
const DROPPED_RESPONSE_HEADERS: ReadonlySet<string> = new Set([
  "content-length",
  "transfer-encoding",
  "connection",
  "keep-alive",
]);

/** Statuses that have no body (https://fetch.spec.whatwg.org/#null-body-status). */
const NULL_BODY_STATUSES: readonly number[] = [101, 103, 204, 205, 304];

const MAX_REQUEST_BYTES = 64 * 1024 * 1024;
const BASE64_CHUNK = 0x80_00;

export type ProviderFetchErrorCode =
  | "bad-request"
  | "refused-host"
  | "network"
  | "timeout"
  | "busy"
  | "too-large";

/** Every failure of the transport itself. The message is safe to show and to log. */
export class ProviderFetchError extends Error {
  readonly code: ProviderFetchErrorCode;

  constructor(code: ProviderFetchErrorCode, message: string) {
    super(message);
    this.name = "ProviderFetchError";
    this.code = code;
  }
}

/** What Rust needs to make one request. */
export interface ProviderRequestPayload {
  /** The body when it is not valid UTF-8 text. */
  bodyBase64: string | null;
  /** The body when it is text (JSON). */
  bodyText: string | null;
  headers: [string, string][];
  id: string;
  method: string;
  url: string;
}

export interface ProviderResponseHead {
  headers: [string, string][];
  status: number;
  statusText: string;
}

/** The Rust side of the transport. Tests pass a fake. */
export interface ProviderTransport {
  cancel: (id: string) => Promise<void>;
  /** The next piece of the response body, or null when it is complete. */
  read: (id: string) => Promise<Uint8Array | null>;
  send: (request: ProviderRequestPayload) => Promise<ProviderResponseHead>;
}

export interface ProviderFetchDeps {
  /** The origin the user allowed for the custom endpoint, or null. */
  approvedCustomOrigin: () => Promise<string | null>;
  newId: () => string;
  transport: ProviderTransport;
}

const abortError = (): DOMException =>
  new DOMException("The request was cancelled.", "AbortError");

const toBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (let start = 0; start < bytes.length; start += BASE64_CHUNK) {
    binary += String.fromCharCode(
      ...bytes.subarray(start, start + BASE64_CHUNK)
    );
  }
  return btoa(binary);
};

/** The body as text when it is valid UTF-8 (cheaper over IPC), else as base64. */
const encodeBody = (
  bytes: Uint8Array | null
): Pick<ProviderRequestPayload, "bodyBase64" | "bodyText"> => {
  if (!bytes || bytes.length === 0) {
    return { bodyText: null, bodyBase64: null };
  }
  try {
    const text = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
    return { bodyText: text, bodyBase64: null };
  } catch {
    return { bodyText: null, bodyBase64: toBase64(bytes) };
  }
};

const TRANSPORT_CODE = /^provider_http:([a-z_]+)$/;

/** Turns a failure of the Rust side into a fixed message. Backend text is never passed on. */
const transportError = (error: unknown, host: string): ProviderFetchError => {
  let text = "";
  if (typeof error === "string") {
    text = error;
  } else if (error instanceof Error) {
    text = error.message;
  }
  const code = TRANSPORT_CODE.exec(text)?.[1];
  switch (code) {
    case "refused":
      return new ProviderFetchError(
        "refused-host",
        `Backstage does not send AI requests to ${host}.`
      );
    case "timeout":
      return new ProviderFetchError(
        "timeout",
        `${host} did not answer in time.`
      );
    case "busy":
      return new ProviderFetchError(
        "busy",
        "Too many AI requests are running. Wait for one to finish and try again."
      );
    case "too_large":
      return new ProviderFetchError(
        "too-large",
        "This request is too large to send."
      );
    case "bad_request":
      return new ProviderFetchError(
        "bad-request",
        "Backstage could not build this AI request."
      );
    default:
      return new ProviderFetchError("network", `Could not reach ${host}.`);
  }
};

const requestHeaders = (request: Request): [string, string][] => {
  const headers: [string, string][] = [];
  for (const [name, value] of request.headers) {
    if (!BLOCKED_REQUEST_HEADERS.has(name.toLowerCase())) {
      headers.push([name, value]);
    }
  }
  return headers;
};

const responseHeaders = (pairs: [string, string][]): Headers => {
  const headers = new Headers();
  for (const [name, value] of pairs) {
    if (DROPPED_RESPONSE_HEADERS.has(name.toLowerCase())) {
      continue;
    }
    try {
      headers.append(name, value);
    } catch {
      // A header the platform cannot represent is left out.
    }
  }
  return headers;
};

const BAD_REQUEST = "Backstage could not build this AI request.";

const toRequest = (input: RequestInfo | URL, init?: RequestInit): Request => {
  try {
    return new Request(input, init);
  } catch {
    // The platform's own message may repeat a header value.
    throw new ProviderFetchError("bad-request", BAD_REQUEST);
  }
};

const throwIfAborted = (signal: AbortSignal): void => {
  if (signal.aborted) {
    throw abortError();
  }
};

/** The body of a request as bytes, or null when it has none. */
const bodyBytes = async (request: Request): Promise<Uint8Array | null> => {
  if (request.body === null) {
    return null;
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MAX_REQUEST_BYTES) {
    throw new ProviderFetchError(
      "too-large",
      "This request is too large to send."
    );
  }
  return bytes;
};

/** One request on its way, from the id Rust knows it by to its end. */
interface InFlight {
  /** The response is complete or failed in Rust: nothing is left to drop. */
  done: () => void;
  /** Tells Rust to drop the request, once. */
  drop: () => void;
}

/** Follows a request: an abort of `signal` drops it in Rust. */
const follow = (
  transport: ProviderTransport,
  id: string,
  signal: AbortSignal
): InFlight => {
  let released = false;
  const release = () => {
    if (released) {
      return;
    }
    released = true;
    transport.cancel(id).catch(() => undefined);
  };
  signal.addEventListener("abort", release, { once: true });
  const stopListening = () => signal.removeEventListener("abort", release);
  return {
    drop: () => {
      release();
      stopListening();
    },
    done: () => {
      released = true;
      stopListening();
    },
  };
};

const hasValidStatus = (head: ProviderResponseHead): boolean =>
  Number.isInteger(head.status) && head.status >= 200 && head.status <= 599;

/** The body of an answer, read from Rust piece by piece as the caller reads it. */
const bodyStream = (
  transport: ProviderTransport,
  id: string,
  signal: AbortSignal,
  flight: InFlight,
  host: string
): ReadableStream<Uint8Array> =>
  new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      try {
        const chunk = await transport.read(id);
        if (chunk === null) {
          flight.done();
          controller.close();
          return;
        }
        controller.enqueue(chunk);
      } catch (error) {
        const aborted = signal.aborted;
        flight.drop();
        controller.error(aborted ? abortError() : transportError(error, host));
      }
    },
    cancel: () => flight.drop(),
  });

/** A `fetch` that goes through the given transport after the allow list check. */
export const createProviderFetch = (deps: ProviderFetchDeps): typeof fetch => {
  const allowed = async (url: string): Promise<UrlVerdict> => {
    const fixed = checkProviderUrl(url, null);
    if (fixed.ok) {
      return fixed;
    }
    let approved: string | null = null;
    try {
      approved = await deps.approvedCustomOrigin();
    } catch {
      approved = null;
    }
    return approved ? checkProviderUrl(url, approved) : fixed;
  };

  const providerFetch = async (
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> => {
    const request = toRequest(input, init);
    const signal = request.signal;
    throwIfAborted(signal);

    const verdict = await allowed(request.url);
    if (!verdict.ok) {
      throw new ProviderFetchError("refused-host", verdict.reason);
    }
    const host = new URL(request.url).hostname;
    if (!ALLOWED_METHODS.includes(request.method)) {
      throw new ProviderFetchError("bad-request", BAD_REQUEST);
    }
    const bytes = await bodyBytes(request);
    throwIfAborted(signal);

    const id = deps.newId();
    const flight = follow(deps.transport, id, signal);
    let head: ProviderResponseHead;
    try {
      head = await deps.transport.send({
        id,
        method: request.method,
        url: request.url,
        headers: requestHeaders(request),
        ...encodeBody(bytes),
      });
    } catch (error) {
      // Rust has dropped a request that failed; an abort was passed on already.
      flight.done();
      throw signal.aborted ? abortError() : transportError(error, host);
    }
    if (signal.aborted) {
      flight.drop();
      throw abortError();
    }
    if (!hasValidStatus(head)) {
      flight.drop();
      throw new ProviderFetchError("network", `Could not reach ${host}.`);
    }

    let body: ReadableStream<Uint8Array> | null = null;
    if (NULL_BODY_STATUSES.includes(head.status)) {
      flight.drop();
    } else {
      body = bodyStream(deps.transport, id, signal, flight, host);
    }

    const response = new Response(body, {
      status: head.status,
      statusText: head.statusText,
      headers: responseHeaders(head.headers),
    });
    Object.defineProperty(response, "url", {
      value: request.url,
      writable: false,
    });
    return response;
  };

  return providerFetch as typeof fetch;
};

const END_OF_BODY = 1;

const tauriTransport: ProviderTransport = {
  send: (request) =>
    tauriInvoke<ProviderResponseHead>("provider_http_send", { request }),
  read: async (id) => {
    const data = await tauriInvoke<ArrayBuffer | number[]>(
      "provider_http_read",
      { id }
    );
    const bytes = new Uint8Array(data);
    // The last byte says whether the body ended; the rest is the data.
    if (bytes.length === 0 || bytes.at(-1) === END_OF_BODY) {
      return null;
    }
    return bytes.subarray(0, bytes.length - 1);
  },
  cancel: async (id) => {
    await tauriInvoke("provider_http_cancel", { id });
  },
};

/** `fetch` for AI provider calls. Give it to the AI SDK as `fetch`. */
export const providerFetch: typeof fetch = createProviderFetch({
  transport: tauriTransport,
  approvedCustomOrigin,
  newId: () => crypto.randomUUID(),
});
