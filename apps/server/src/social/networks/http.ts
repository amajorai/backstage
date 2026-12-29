import { NETWORK_NAMES, type Network } from "@backstage/social/networks";
import { NetworkFailure } from "../problem.js";
import type { Social } from "../store.js";

const TIMEOUT = 60_000;
const UPLOAD_TIMEOUT = 300_000;
const REASON_LENGTH = 200;
const ENDED_LOGINS = new Set([
  "AccountTakedown",
  "AuthMissing",
  "ExpiredToken",
  "InvalidToken",
]);

export interface NetworkRequest {
  network: Network;
  /** The one request that makes the post public. */
  publishes?: boolean;
  signal?: AbortSignal;
  /** Sends a file, so it may take longer. */
  uploads?: boolean;
  url: string;
}

interface ErrorBody {
  detail?: unknown;
  error?: unknown;
  error_description?: unknown;
  errors?: { message?: unknown }[];
  message?: unknown;
}

/** The body as JSON, or an empty object when it is something else. */
export async function readJson<T extends object>(
  response: Response
): Promise<Partial<T>> {
  const body: unknown = await response.json().catch(() => null);
  return typeof body === "object" && body !== null ? (body as Partial<T>) : {};
}

function reasonOf(body: ErrorBody): string | null {
  const candidates = [
    body.message,
    body.detail,
    body.error_description,
    Array.isArray(body.errors) ? body.errors[0]?.message : null,
    body.error,
  ];
  const reason = candidates.find(
    (value) => typeof value === "string" && value.trim() !== ""
  );
  return typeof reason === "string" ? reason.slice(0, REASON_LENGTH) : null;
}

function failureOf(
  request: NetworkRequest,
  status: number,
  body: ErrorBody
): NetworkFailure {
  const name = NETWORK_NAMES[request.network];
  const reason = reasonOf(body);
  if (
    status === 401 ||
    (typeof body.error === "string" && ENDED_LOGINS.has(body.error))
  ) {
    return new NetworkFailure(
      "unlinked",
      `${name} ended the login. Link the account again.`
    );
  }
  if (status === 429) {
    return new NetworkFailure("later", `${name} asked us to slow down.`);
  }
  if (status >= 500 || status === 408) {
    return request.publishes
      ? new NetworkFailure(
          "unknown",
          `${name} had a problem while the post went out.`
        )
      : new NetworkFailure("later", `${name} had a problem.`);
  }
  return new NetworkFailure(
    "refused",
    reason ? `${name} said: ${reason}` : `${name} refused the post.`
  );
}

/**
 * One request to a network. Every failure is told apart by whether the post
 * can be public: only a clear answer counts as "not posted", and a lost one
 * after the publishing request is unknown.
 */
export async function callNetwork(
  social: Social,
  request: NetworkRequest,
  init: RequestInit = {}
): Promise<Response> {
  const name = NETWORK_NAMES[request.network];
  const limit = AbortSignal.timeout(request.uploads ? UPLOAD_TIMEOUT : TIMEOUT);
  let response: Response;
  try {
    response = await social.fetch(request.url, {
      ...init,
      // A login is only ever sent to the address it is for.
      redirect: "error",
      // On a connection used before, the runtime may send a request again by
      // itself when that connection breaks. A post gets a new one.
      ...(request.publishes ? { keepalive: false } : {}),
      signal: request.signal ? AbortSignal.any([request.signal, limit]) : limit,
    });
  } catch {
    throw request.publishes
      ? new NetworkFailure("unknown", `${name} did not answer.`)
      : new NetworkFailure("later", `${name} could not be reached.`);
  }
  if (!response.ok) {
    throw failureOf(
      request,
      response.status,
      await readJson<ErrorBody>(response)
    );
  }
  return response;
}

/** The body of a request that sends JSON. */
export function jsonInit(body: unknown, token?: string): RequestInit {
  return {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  };
}

export function formInit(
  fields: Record<string, string>,
  headers: Record<string, string> = {}
): RequestInit {
  return {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      ...headers,
    },
    body: new URLSearchParams(fields).toString(),
  };
}

/** Waits between two looks at a file the network is still working on. */
export function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new NetworkFailure("later", "The upload took too long."));
      return;
    }
    const timer = setTimeout(done, ms);
    function done() {
      signal.removeEventListener("abort", stop);
      resolve();
    }
    function stop() {
      clearTimeout(timer);
      reject(new NetworkFailure("later", "The upload took too long."));
    }
    signal.addEventListener("abort", stop, { once: true });
  });
}
