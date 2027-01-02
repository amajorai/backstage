import { request } from "node:http";

/**
 * How long a call may take. The longest tool (a transcript, reading videos)
 * may run for 10 minutes, and the app can wait for the user's yes before it
 * starts, so this leaves room for both.
 */
export const CALL_LIMIT_MS = 15 * 60 * 1000;

const BAD_GATEWAY = 502;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Statuses a `Response` may not have a body with. */
const NO_BODY = new Set([204, 205, 304]);

interface BridgeRequest {
  body: string;
  headers?: Record<string, string>;
  method: "POST";
}

/**
 * Sends one request and waits for the whole answer. Not `fetch`: Node's own
 * gives up after 5 minutes without an answer, and that cannot be changed
 * there. A redirect is not followed, so the token stays on this address.
 */
const send = (
  url: URL,
  { body, headers, method }: BridgeRequest,
  limitMs: number
): Promise<Response> =>
  new Promise((resolve, reject) => {
    const call = request(
      url,
      { headers, method, signal: AbortSignal.timeout(limitMs) },
      (answer) => {
        const parts: Buffer[] = [];
        answer.on("data", (part: Buffer) => parts.push(part));
        answer.on("error", reject);
        answer.on("end", () => {
          const status = answer.statusCode ?? BAD_GATEWAY;
          const text = Buffer.concat(parts).toString("utf8");
          resolve(new Response(NO_BODY.has(status) ? null : text, { status }));
        });
      }
    );
    call.on("error", reject);
    call.end(body);
  });

export function bridgeClient(
  base: string,
  token: string | undefined,
  limitMs = CALL_LIMIT_MS
) {
  const url = new URL(base);
  if (
    url.protocol !== "http:" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("BACKSTAGE_API_URL must be a local HTTP bridge origin");
  }
  if (!(token && TOKEN.test(token))) {
    throw new Error(
      "Copy the authenticated MCP configuration from Backstage Settings"
    );
  }
  // The bridge has one route, `POST /mcp` (JSON-RPC). The old REST routes
  // (`/api/tools`, `/api/tools/call`) are gone.
  return (path: "/mcp", init: BridgeRequest) =>
    send(
      new URL(path, url),
      {
        ...init,
        headers: { ...init.headers, Authorization: `Bearer ${token}` },
      },
      limitMs
    );
}
