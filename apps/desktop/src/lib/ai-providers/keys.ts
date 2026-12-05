// API keys of the AI providers. They live in Backstage's secure storage
// (encrypted on disk, the master key in the OS keychain) and are read only at
// the moment a request is built or an agent process is started.
//
// Rules of this file:
// - A provider id is checked against a fixed pattern and the catalog before it
//   becomes a storage name, so a caller cannot reach any other secure storage
//   entry (bridge token, YouTube tokens, license).
// - Nothing here logs. No error carries a key, the text of a backend error or
//   the id a caller passed in (a caller that mixes up its arguments must not
//   leak the key through the message).

import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { getProvider, isProviderId, type ProviderId } from "./catalog";

/** The secure storage commands this file needs. Tests pass a fake. */
export type SecureStorageInvoke = (
  command: string,
  args: Record<string, unknown>
) => Promise<unknown>;

export type ProviderKeyErrorCode =
  | "invalid-provider"
  | "invalid-key"
  | "storage-unavailable"
  | "storage-failed";

/** Every failure of this file. The message is safe to show and to log. */
export class ProviderKeyError extends Error {
  readonly code: ProviderKeyErrorCode;

  constructor(code: ProviderKeyErrorCode, message: string) {
    super(message);
    this.name = "ProviderKeyError";
    this.code = code;
  }
}

/** What a provider id may look like at all. The catalog is checked as well. */
export const PROVIDER_ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

const STORAGE_PREFIX = "ai_provider_key_";

/**
 * Entries that existed before the provider layer. The Gemini key keeps its
 * old name, so a key saved by an earlier version is found without a migration.
 */
const LEGACY_STORAGE_NAMES: ReadonlyMap<ProviderId, string> = new Map([
  ["google", "gemini_api_key"],
]);

/**
 * The origin the user allowed for the custom endpoint
 * (`provider-fetch.ts`, and `provider_http.rs` reads the same entry).
 */
export const CUSTOM_ENDPOINT_ENTRY = "ai_custom_endpoint_origin";

/** Secure storage holds at most 8192 bytes per entry; no real key comes close. */
const MAX_KEY_LENGTH = 4096;

/** Printable ASCII without spaces: what can travel in an HTTP header. */
const KEY_PATTERN = /^[\x21-\x7e]+$/;

const AGENT_ENV_PROVIDERS: readonly string[] = ["anthropic", "openai"];

const NOT_INITIALIZED = "not initialized";

const invalidProvider = (): ProviderKeyError =>
  new ProviderKeyError(
    "invalid-provider",
    "This is not an AI provider Backstage knows."
  );

/** The checked catalog id, or a thrown error that does not echo the input. */
const checkedProviderId = (providerId: unknown): ProviderId => {
  if (
    typeof providerId !== "string" ||
    !PROVIDER_ID_PATTERN.test(providerId) ||
    !isProviderId(providerId)
  ) {
    throw invalidProvider();
  }
  return providerId;
};

const isLocal = (id: ProviderId): boolean =>
  getProvider(id)?.authKind === "local";

const providerName = (id: ProviderId): string => getProvider(id)?.name ?? id;

/** The secure storage entry of a provider's key. Exported for tests. */
export const storageNameFor = (providerId: string): string => {
  const id = checkedProviderId(providerId);
  return LEGACY_STORAGE_NAMES.get(id) ?? `${STORAGE_PREFIX}${id}`;
};

/** Turns any backend failure into a fixed message. The cause is dropped on purpose. */
const storageError = (error: unknown): ProviderKeyError => {
  let text = "";
  if (typeof error === "string") {
    text = error;
  } else if (error instanceof Error) {
    text = error.message;
  }
  if (text.includes(NOT_INITIALIZED)) {
    return new ProviderKeyError(
      "storage-unavailable",
      "Backstage could not open its secure storage, so saved keys cannot be read or changed right now. Nothing was deleted. Restart Backstage and try again."
    );
  }
  return new ProviderKeyError(
    "storage-failed",
    "Backstage's secure storage did not answer. Your saved keys were not changed. Try again."
  );
};

const cleanKey = (key: unknown): string | null => {
  if (typeof key !== "string") {
    return null;
  }
  const trimmed = key.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_KEY_LENGTH ||
    !KEY_PATTERN.test(trimmed)
  ) {
    return null;
  }
  return trimmed;
};

export interface ProviderKeys {
  getProviderKey: (providerId: string) => Promise<string | null>;
  getProviderKeyForAgentEnv: (
    providerId: "anthropic" | "openai"
  ) => Promise<string | null>;
  hasProviderKey: (providerId: string) => Promise<boolean>;
  removeProviderKey: (providerId: string) => Promise<void>;
  setProviderKey: (providerId: string, key: string) => Promise<void>;
}

/** The key functions on a given secure storage. The app uses Tauri's `invoke`. */
export const createProviderKeys = (
  invoke: SecureStorageInvoke
): ProviderKeys => {
  const call = async (
    command: string,
    args: Record<string, unknown>
  ): Promise<unknown> => {
    try {
      return await invoke(command, args);
    } catch (error) {
      throw storageError(error);
    }
  };

  const getProviderKey = async (providerId: string): Promise<string | null> => {
    const id = checkedProviderId(providerId);
    if (isLocal(id)) {
      return null;
    }
    const stored = await call("secure_storage_retrieve", {
      key: storageNameFor(id),
    });
    if (typeof stored !== "string" || stored.trim().length === 0) {
      return null;
    }
    const key = cleanKey(stored);
    if (!key) {
      throw new ProviderKeyError(
        "invalid-key",
        `The saved ${providerName(id)} key cannot be used. Remove it in Settings > AI and add it again.`
      );
    }
    return key;
  };

  const setProviderKey = async (
    providerId: string,
    key: string
  ): Promise<void> => {
    const id = checkedProviderId(providerId);
    if (isLocal(id)) {
      throw new ProviderKeyError(
        "invalid-provider",
        `${providerName(id)} runs on this computer and needs no key.`
      );
    }
    const cleaned = cleanKey(key);
    if (!cleaned) {
      throw new ProviderKeyError(
        "invalid-key",
        "This does not look like an API key. A key has no spaces or line breaks."
      );
    }
    await call("secure_storage_store", {
      key: storageNameFor(id),
      value: cleaned,
    });
  };

  const removeProviderKey = async (providerId: string): Promise<void> => {
    const id = checkedProviderId(providerId);
    if (isLocal(id)) {
      return;
    }
    // For Google this is the old `gemini_api_key` entry: the id maps to it.
    await call("secure_storage_remove_encrypted", { key: storageNameFor(id) });
    if (id === "custom") {
      // Removing the custom endpoint also withdraws the permission to call it.
      await call("secure_storage_remove_encrypted", {
        key: CUSTOM_ENDPOINT_ENTRY,
      });
    }
  };

  const hasProviderKey = async (providerId: string): Promise<boolean> => {
    const id = checkedProviderId(providerId);
    if (isLocal(id)) {
      return false;
    }
    const exists = await call("secure_storage_exists", {
      key: storageNameFor(id),
    });
    return exists === true;
  };

  const getProviderKeyForAgentEnv = (
    providerId: "anthropic" | "openai"
  ): Promise<string | null> => {
    // The type is not there at run time: only these two ever reach a child process.
    if (!AGENT_ENV_PROVIDERS.includes(providerId)) {
      return Promise.reject(invalidProvider());
    }
    return getProviderKey(providerId);
  };

  return {
    getProviderKey,
    setProviderKey,
    removeProviderKey,
    hasProviderKey,
    getProviderKeyForAgentEnv,
  };
};

const appKeys = createProviderKeys((command, args) =>
  tauriInvoke(command, args)
);

/** The saved key of a provider, or null when none is saved. */
export const getProviderKey: (providerId: string) => Promise<string | null> =
  appKeys.getProviderKey;

/** Saves a provider's key in secure storage, replacing an earlier one. */
export const setProviderKey: (
  providerId: string,
  key: string
) => Promise<void> = appKeys.setProviderKey;

/** Deletes a provider's key. Not an error when none is saved. */
export const removeProviderKey: (providerId: string) => Promise<void> =
  appKeys.removeProviderKey;

/** Whether a key is saved, without reading it. */
export const hasProviderKey: (providerId: string) => Promise<boolean> =
  appKeys.hasProviderKey;

/**
 * The key for the environment of an agent process the user asked Backstage to
 * start with it ("Use my API key from Backstage"). Only Anthropic and OpenAI.
 */
export const getProviderKeyForAgentEnv: (
  providerId: "anthropic" | "openai"
) => Promise<string | null> = appKeys.getProviderKeyForAgentEnv;
