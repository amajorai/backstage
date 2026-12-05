// The one way AI provider requests leave Backstage. `providerFetch` has the
// shape of `fetch`, but the request is made by Rust (`provider_http.rs`), so
// it is not blocked by browser CORS, and only for hosts on the allow list:
// the official API hosts of the catalog, Ollama and LM Studio on this
// computer, and one custom endpoint the user allowed by hand.
//
// The allow list is checked twice: here (to fail early with a clear message)
// and in Rust (the check that counts). The two lists are compared by a test.
//
// No error of this file carries a URL path, a query, a header or a body:
// messages name the host and nothing else.

import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { CUSTOM_ENDPOINT_ENTRY, type SecureStorageInvoke } from "./keys";

/** Official API hosts: https on the default port, nothing else. */
export const PROVIDER_HOSTS: readonly string[] = [
  "api.anthropic.com",
  "api.openai.com",
  "generativelanguage.googleapis.com",
  "openrouter.ai",
  "api.x.ai",
  "api.groq.com",
  "api.mistral.ai",
  "api.deepseek.com",
  "api.together.xyz",
  "api.fireworks.ai",
  "api.cerebras.ai",
  "api.perplexity.ai",
  "api.moonshot.ai",
  "integrate.api.nvidia.com",
];

/** Ollama and LM Studio on this computer, plain http on their fixed ports. */
export const LOCAL_ORIGINS: readonly string[] = [
  "http://localhost:11434",
  "http://127.0.0.1:11434",
  "http://localhost:1234",
  "http://127.0.0.1:1234",
];

/** `{resource}.openai.azure.com`: the resource name is one DNS label. */
const AZURE_HOST = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?\.openai\.azure\.com$/;

/** `bedrock-runtime.{region}.amazonaws.com`, for example us-east-1 or us-gov-west-1. */
const BEDROCK_HOST =
  /^bedrock-runtime\.[a-z]{2}(?:-[a-z]{1,16}){1,2}-[0-9]\.amazonaws\.com$/;

const LOOPBACK_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "[::1]"];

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

const MAX_URL_LENGTH = 2048;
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

export type UrlVerdict =
  | { ok: true; kind: "provider" | "local" | "custom"; origin: string }
  | { ok: false; reason: string };

export type EndpointVerdict = { ok: true } | { ok: false; reason: string };

const parseUrl = (raw: string): URL | null => {
  if (typeof raw !== "string" || raw.length > MAX_URL_LENGTH) {
    return null;
  }
  try {
    return new URL(raw);
  } catch {
    return null;
  }
};

const isLoopback = (url: URL): boolean =>
  LOOPBACK_HOSTS.includes(url.hostname);

/** https anywhere, plain http only when the address is this computer. */
const hasCustomScheme = (url: URL): boolean =>
  url.protocol === "https:" || (url.protocol === "http:" && isLoopback(url));

/**
 * Whether Backstage may send an AI request to this URL. `approvedCustomOrigin`
 * is the origin the user allowed for the custom endpoint, or null.
 */
export const checkProviderUrl = (
  rawUrl: string,
  approvedCustomOrigin: string | null
): UrlVerdict => {
  const url = parseUrl(rawUrl);
  if (!url) {
    return { ok: false, reason: "This is not a web address." };
  }
  if (url.username || url.password) {
    return {
      ok: false,
      reason: "An address with a user name or password in it is not allowed.",
    };
  }
  const host = url.hostname;
  if (url.protocol === "https:" && url.port === "") {
    if (
      PROVIDER_HOSTS.includes(host) ||
      AZURE_HOST.test(host) ||
      BEDROCK_HOST.test(host)
    ) {
      return { ok: true, kind: "provider", origin: url.origin };
    }
  }
  if (LOCAL_ORIGINS.includes(url.origin)) {
    return { ok: true, kind: "local", origin: url.origin };
  }
  if (
    approvedCustomOrigin &&
    url.origin === approvedCustomOrigin &&
    hasCustomScheme(url)
  ) {
    return { ok: true, kind: "custom", origin: url.origin };
  }
  return {
    ok: false,
    reason: `Backstage does not send AI requests to ${host || "this address"}. Add it as a custom endpoint in Settings > AI first.`,
  };
};

/** The rules a custom endpoint's base URL must meet, and the origin it stands for. */
export const customEndpointOrigin = (
  baseUrl: string
): { ok: true; origin: string } | { ok: false; reason: string } => {
  const url = parseUrl(typeof baseUrl === "string" ? baseUrl.trim() : "");
  if (!url) {
    return {
      ok: false,
      reason:
        "Enter the full address of the endpoint, for example https://example.com/v1.",
    };
  }
  if (url.username || url.password) {
    return {
      ok: false,
      reason:
        "Leave the user name and password out of the address. The key goes in the key field.",
    };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, reason: "A custom endpoint must use https." };
  }
  if (!hasCustomScheme(url)) {
    return {
      ok: false,
      reason:
        "A custom endpoint must use https. Plain http is only allowed for an address on this computer (localhost).",
    };
  }
  if (!url.hostname) {
    return { ok: false, reason: "The address has no host name." };
  }
  if (url.search || url.hash) {
    return {
      ok: false,
      reason: "Leave out everything from ? or # on. The address ends at /v1.",
    };
  }
  return { ok: true, origin: url.origin };
};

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
    let request: Request;
    try {
      request = new Request(input, init);
    } catch {
      // The platform's own message may repeat a header value.
      throw new ProviderFetchError(
        "bad-request",
        "Backstage could not build this AI request."
      );
    }
    const signal = request.signal;
    if (signal.aborted) {
      throw abortError();
    }

    const verdict = await allowed(request.url);
    if (!verdict.ok) {
      throw new ProviderFetchError("refused-host", verdict.reason);
    }
    const host = new URL(request.url).hostname;
    if (!ALLOWED_METHODS.includes(request.method)) {
      throw new ProviderFetchError(
        "bad-request",
        "Backstage could not build this AI request."
      );
    }

    let bytes: Uint8Array | null = null;
    if (request.body !== null) {
      bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.length > MAX_REQUEST_BYTES) {
        throw new ProviderFetchError(
          "too-large",
          "This request is too large to send."
        );
      }
    }
    if (signal.aborted) {
      throw abortError();
    }

    const id = deps.newId();
    let released = false;
    const release = () => {
      if (released) {
        return;
      }
      released = true;
      deps.transport.cancel(id).catch(() => undefined);
    };
    const onAbort = () => release();
    signal.addEventListener("abort", onAbort, { once: true });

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
      signal.removeEventListener("abort", onAbort);
      if (signal.aborted) {
        throw abortError();
      }
      throw transportError(error, host);
    }
    if (signal.aborted) {
      release();
      throw abortError();
    }
    if (
      !Number.isInteger(head.status) ||
      head.status < 200 ||
      head.status > 599
    ) {
      release();
      signal.removeEventListener("abort", onAbort);
      throw new ProviderFetchError("network", `Could not reach ${host}.`);
    }

    const finish = () => {
      // The response is complete: Rust has dropped it already.
      released = true;
      signal.removeEventListener("abort", onAbort);
    };

    let body: ReadableStream<Uint8Array> | null = null;
    if (NULL_BODY_STATUSES.includes(head.status)) {
      release();
      signal.removeEventListener("abort", onAbort);
    } else {
      body = new ReadableStream<Uint8Array>({
        pull: async (controller) => {
          try {
            const chunk = await deps.transport.read(id);
            if (chunk === null) {
              finish();
              controller.close();
              return;
            }
            controller.enqueue(chunk);
          } catch (error) {
            const aborted = signal.aborted;
            release();
            signal.removeEventListener("abort", onAbort);
            controller.error(
              aborted ? abortError() : transportError(error, host)
            );
          }
        },
        cancel: () => {
          release();
          signal.removeEventListener("abort", onAbort);
        },
      });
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

export interface CustomEndpointDeps {
  /** Asks the user, naming the origin. True only for a clear yes. */
  confirm: (origin: string) => Promise<boolean>;
  storage: SecureStorageInvoke;
}

/** Reads the allowed custom origin. Anything that is not a clean origin counts as none. */
export const readApprovedCustomOrigin = async (
  storage: SecureStorageInvoke
): Promise<string | null> => {
  const stored = await storage("secure_storage_retrieve", {
    key: CUSTOM_ENDPOINT_ENTRY,
  });
  if (typeof stored !== "string") {
    return null;
  }
  const parsed = customEndpointOrigin(stored);
  return parsed.ok && parsed.origin === stored ? stored : null;
};

/**
 * The check a custom endpoint passes before anything is sent to it. Called
 * from Settings > AI when the user tests or saves the endpoint. The address
 * must meet the rules of `customEndpointOrigin`, and the user is asked once
 * per origin; the answer is kept in secure storage, where Rust reads it.
 */
export const createAllowCustomEndpoint =
  (deps: CustomEndpointDeps) =>
  async (baseUrl: string): Promise<EndpointVerdict> => {
    const parsed = customEndpointOrigin(baseUrl);
    if (!parsed.ok) {
      return parsed;
    }
    const fixed = checkProviderUrl(baseUrl.trim(), null);
    if (fixed.ok) {
      // A host Backstage talks to anyway needs no extra permission.
      return { ok: true };
    }
    let approved: string | null;
    try {
      approved = await readApprovedCustomOrigin(deps.storage);
    } catch {
      return {
        ok: false,
        reason:
          "Backstage could not open its secure storage, so the endpoint cannot be allowed right now. Restart Backstage and try again.",
      };
    }
    if (approved === parsed.origin) {
      return { ok: true };
    }
    let yes = false;
    try {
      yes = (await deps.confirm(parsed.origin)) === true;
    } catch {
      yes = false;
    }
    if (!yes) {
      return {
        ok: false,
        reason: "The endpoint was not allowed, so nothing was sent to it.",
      };
    }
    try {
      await deps.storage("secure_storage_store", {
        key: CUSTOM_ENDPOINT_ENTRY,
        value: parsed.origin,
      });
    } catch {
      return {
        ok: false,
        reason:
          "Backstage could not save the permission for this endpoint. Restart Backstage and try again.",
      };
    }
    return { ok: true };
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

const tauriStorage: SecureStorageInvoke = (command, args) =>
  tauriInvoke(command, args);

const askInWindow = async (origin: string): Promise<boolean> => {
  const { ask } = await import("@tauri-apps/plugin-dialog");
  return ask(
    `Backstage will send your prompts, your images and the key you enter for this endpoint to:\n\n${origin}\n\nOnly allow an address you trust.`,
    {
      title: "Allow this AI endpoint?",
      kind: "warning",
      okLabel: "Allow",
      cancelLabel: "Cancel",
    }
  );
};

/** `fetch` for AI provider calls. Give it to the AI SDK as `fetch`. */
export const providerFetch: typeof fetch = createProviderFetch({
  transport: tauriTransport,
  approvedCustomOrigin: () => readApprovedCustomOrigin(tauriStorage),
  newId: () => crypto.randomUUID(),
});

/** See `createAllowCustomEndpoint`. */
export const allowCustomEndpoint: (
  baseUrl: string
) => Promise<EndpointVerdict> = createAllowCustomEndpoint({
  storage: tauriStorage,
  confirm: askInWindow,
});
