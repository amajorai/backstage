// Where AI provider requests may go. Pure rules, no network and no storage.
//
// The same rules are written in Rust (`src-tauri/src/provider_http/hosts.rs`),
// and that is the check that counts: this file only fails early with a clear
// message. Both sides are tested against the same cases
// (`src-tauri/src/provider_http/cases.json`).
//
// No message of this file carries a URL path, a query or a fragment: a
// refusal names the host and nothing else.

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

/** The only hosts plain http is ever sent to. */
export const LOOPBACK_HOSTS: readonly string[] = [
  "localhost",
  "127.0.0.1",
  "[::1]",
];

/** `{resource}.openai.azure.com`: the resource name is one DNS label. */
const AZURE_HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.openai\.azure\.com$/;

/** `bedrock-runtime.{region}.amazonaws.com`, for example us-east-1 or us-gov-west-1. */
const BEDROCK_HOST =
  /^bedrock-runtime\.[a-z]{2}(?:-[a-z]{1,16}){1,2}-[0-9]\.amazonaws\.com$/;

export const MAX_URL_LENGTH = 2048;

export type UrlVerdict =
  | { ok: true; kind: "provider" | "local" | "custom"; origin: string }
  | { ok: false; reason: string };

export type OriginVerdict =
  | { ok: true; origin: string }
  | { ok: false; reason: string };

const utf8Length = (text: string): number =>
  new TextEncoder().encode(text).length;

const parseUrl = (raw: string): URL | null => {
  // Rust counts bytes, so this does too.
  if (typeof raw !== "string" || utf8Length(raw) > MAX_URL_LENGTH) {
    return null;
  }
  try {
    return new URL(raw);
  } catch {
    return null;
  }
};

const isLoopback = (url: URL): boolean => LOOPBACK_HOSTS.includes(url.hostname);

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
  if (
    url.protocol === "https:" &&
    url.port === "" &&
    (PROVIDER_HOSTS.includes(host) ||
      AZURE_HOST.test(host) ||
      BEDROCK_HOST.test(host))
  ) {
    return { ok: true, kind: "provider", origin: url.origin };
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
export const customEndpointOrigin = (baseUrl: string): OriginVerdict => {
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
