// The user's own OpenAI compatible endpoint: how its address becomes allowed.
//
// The window cannot allow an address by itself. It asks Rust
// (`src-tauri/src/provider_http/custom_endpoint.rs`), Rust checks the address,
// asks the user in a native dialog that names the origin, and keeps the
// answer in a secure storage entry the window's own commands cannot read or
// write. So a script that runs in the window cannot allow an address on the
// user's behalf. One custom origin is allowed at a time.
//
// No message of this file carries more of the address than its origin.

import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { customEndpointOrigin, type OriginVerdict } from "./provider-hosts";

/** The Rust commands this file needs. Tests pass a fake. */
export type CustomEndpointInvoke = (
  command: string,
  args: Record<string, unknown>
) => Promise<unknown>;

const TRANSPORT_CODE = /^provider_http:([a-z_]+)$/;

const NOT_ALLOWED = "The endpoint was not allowed, so nothing was sent to it.";

const codeOf = (error: unknown): string | null => {
  let text = "";
  if (typeof error === "string") {
    text = error;
  } else if (error instanceof Error) {
    text = error.message;
  }
  return TRANSPORT_CODE.exec(text)?.[1] ?? null;
};

/** Turns a refusal of the Rust side into a fixed message. Backend text is never passed on. */
const refusal = (error: unknown): string => {
  switch (codeOf(error)) {
    case "not_allowed":
      return NOT_ALLOWED;
    case "busy":
      return "Backstage is already asking about an endpoint. Answer that question first.";
    case "storage":
      return "Backstage could not open its secure storage, so the endpoint cannot be allowed right now. Restart Backstage and try again.";
    case "bad_request":
      return "Enter the full address of the endpoint, for example https://example.com/v1.";
    default:
      return "Backstage could not check this endpoint. Try again.";
  }
};

export interface CustomEndpoint {
  /**
   * The check a custom endpoint passes before anything is sent to it. Called
   * from Settings > AI when the user tests or saves the endpoint. For a new
   * origin the user is asked in a native dialog; a yes replaces the origin
   * allowed before.
   */
  allowCustomEndpoint: (baseUrl: string) => Promise<OriginVerdict>;
  /** The origin the user allowed, or null. Anything that is not a clean origin counts as none. */
  approvedCustomOrigin: () => Promise<string | null>;
  /** Withdraws the permission. Not an error when none was given. */
  forgetCustomEndpoint: () => Promise<void>;
}

export const createCustomEndpoint = (
  invoke: CustomEndpointInvoke
): CustomEndpoint => {
  const approvedCustomOrigin = async (): Promise<string | null> => {
    const stored = await invoke("provider_http_custom_endpoint", {});
    if (typeof stored !== "string") {
      return null;
    }
    const parsed = customEndpointOrigin(stored);
    return parsed.ok && parsed.origin === stored ? stored : null;
  };

  const allowCustomEndpoint = async (
    baseUrl: string
  ): Promise<OriginVerdict> => {
    // Checked here first for a message that says what is wrong.
    const parsed = customEndpointOrigin(baseUrl);
    if (!parsed.ok) {
      return parsed;
    }
    let allowed: unknown;
    try {
      allowed = await invoke("provider_http_allow_custom_endpoint", {
        baseUrl: baseUrl.trim(),
      });
    } catch (error) {
      return { ok: false, reason: refusal(error) };
    }
    // Rust answers with the origin it allowed. Anything else is a no.
    if (allowed !== parsed.origin) {
      return { ok: false, reason: NOT_ALLOWED };
    }
    return parsed;
  };

  const forgetCustomEndpoint = async (): Promise<void> => {
    await invoke("provider_http_forget_custom_endpoint", {});
  };

  return { approvedCustomOrigin, allowCustomEndpoint, forgetCustomEndpoint };
};

const app = createCustomEndpoint((command, args) => tauriInvoke(command, args));

/** See `CustomEndpoint.approvedCustomOrigin`. */
export const approvedCustomOrigin: () => Promise<string | null> =
  app.approvedCustomOrigin;

/** See `CustomEndpoint.allowCustomEndpoint`. */
export const allowCustomEndpoint: (baseUrl: string) => Promise<OriginVerdict> =
  app.allowCustomEndpoint;

/** See `CustomEndpoint.forgetCustomEndpoint`. */
export const forgetCustomEndpoint: () => Promise<void> =
  app.forgetCustomEndpoint;
