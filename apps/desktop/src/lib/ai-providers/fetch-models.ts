// Reads a provider's live model list through `providerFetch`. Falls back to
// the catalog's static list when the provider has no list endpoint or the
// call fails. The key goes only into the request header, never into the URL
// or an error message.

import type { ProviderDefinition, ProviderModel } from "./catalog";
import { nextPageCursor, parseModelList } from "./model-lists";
import type { ProviderConnection } from "./sdk";

const MAX_PAGES = 10;

export interface ModelListResult {
  /** Why the live list could not be read, when `source` is "static". */
  error?: string;
  models: ProviderModel[];
  source: "live" | "static";
}

interface ListRequest {
  headers: Record<string, string>;
  url: string;
}

/** The request for one page of a provider's model list. Exported for tests. */
export const buildListRequest = (
  connection: Pick<ProviderConnection, "apiKey" | "baseUrl" | "provider">,
  cursor?: string
): ListRequest | null => {
  const { provider, baseUrl, apiKey } = connection;
  const headers: Record<string, string> = { Accept: "application/json" };
  switch (provider.modelList) {
    case "anthropic": {
      if (apiKey) {
        headers["x-api-key"] = apiKey;
      }
      headers["anthropic-version"] = "2023-06-01";
      const params = new URLSearchParams({ limit: "1000" });
      if (cursor) {
        params.set("after_id", cursor);
      }
      return { url: `${baseUrl}/models?${params.toString()}`, headers };
    }
    case "google": {
      if (apiKey) {
        headers["x-goog-api-key"] = apiKey;
      }
      const params = new URLSearchParams({ pageSize: "1000" });
      if (cursor) {
        params.set("pageToken", cursor);
      }
      return { url: `${baseUrl}/models?${params.toString()}`, headers };
    }
    case "openrouter":
      // The list is public; the key is not sent.
      return { url: `${baseUrl}/models`, headers };
    case "openai":
    case "together":
    case "mistral":
      if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
      }
      return { url: `${baseUrl}/models`, headers };
    case "static":
      return null;
    default:
      return null;
  }
};

const staticList = (
  provider: ProviderDefinition,
  error?: string
): ModelListResult => ({
  models: [...provider.staticModels],
  source: "static",
  error,
});

const describeStatus = (status: number): string => {
  if (status === 401 || status === 403) {
    return "The provider refused the key.";
  }
  if (status === 404) {
    return "The provider has no model list at this address.";
  }
  if (status === 429) {
    return "The provider is rate limiting this key. Try again in a minute.";
  }
  return `The provider answered with status ${status}.`;
};

/**
 * The provider's models. `live` when the list endpoint answered, `static`
 * otherwise (with `error` saying why, for the Test button).
 */
export const listProviderModels = async (
  connection: Pick<ProviderConnection, "apiKey" | "baseUrl" | "provider">,
  fetchImpl?: typeof fetch
): Promise<ModelListResult> => {
  const { provider } = connection;
  // Security's transport, loaded on use; tests pass a fake instead.
  const doFetch = fetchImpl ?? (await import("./provider-fetch")).providerFetch;
  const models: ProviderModel[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const request = buildListRequest(connection, cursor);
    if (!request) {
      return staticList(provider);
    }
    let response: Response;
    try {
      response = await doFetch(request.url, { headers: request.headers });
    } catch {
      return staticList(
        provider,
        provider.authKind === "local"
          ? `${provider.name} is not running on this computer.`
          : `Could not reach ${provider.name}.`
      );
    }
    if (!response.ok) {
      return staticList(provider, describeStatus(response.status));
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      return staticList(
        provider,
        "The provider sent a list Backstage cannot read."
      );
    }
    models.push(...parseModelList(provider.modelList, json));
    cursor = nextPageCursor(provider.modelList, json);
    if (!cursor) {
      break;
    }
  }
  return { models, source: "live" };
};
