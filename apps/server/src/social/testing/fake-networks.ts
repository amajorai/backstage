import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { Network } from "@backstage/social/networks";

/** What goes wrong with the next request to one address. */
export type Trouble =
  /** The network does its work, then the connection breaks. */
  | "lost"
  /** Another answer. With `posts`, the network did its work all the same. */
  | { body?: unknown; posts?: boolean; status: number };

export interface Call {
  body: Buffer;
  headers: IncomingMessage["headers"];
  host: string;
  method: string;
  path: string;
  query: URLSearchParams;
}

export interface MadePost {
  body: Record<string, unknown>;
  key: string | null;
  network: Network;
  text: string;
}

interface Answer {
  body: unknown;
  headers?: Record<string, string>;
}

const HOUR = 3_600_000;

export const FAKE_PASSWORD = "abcd-efgh-ijkl-mnop";

function readJson(call: Call): Record<string, unknown> {
  return JSON.parse(call.body.toString("utf8")) as Record<string, unknown>;
}

async function readCall(request: IncomingMessage): Promise<Call> {
  const parts: Buffer[] = [];
  for await (const part of request) {
    parts.push(Buffer.from(part));
  }
  const url = new URL(request.url ?? "/", "http://fake");
  return {
    body: Buffer.concat(parts),
    headers: request.headers,
    host: String(request.headers["x-fake-host"] ?? ""),
    method: request.method ?? "GET",
    path: url.pathname,
    query: url.searchParams,
  };
}

/**
 * All four networks on one local server, reached over real connections. It
 * remembers every request and every post, and a test can make it fail.
 */
export async function startFakeNetworks(now: () => Date) {
  const calls: Call[] = [];
  const posts: MadePost[] = [];
  const troubles = new Map<string, Trouble[]>();
  const holds = new Map<string, Promise<void>>();
  let made = 0;

  const token = (kind: string) => {
    made += 1;
    const body = JSON.stringify({
      exp: Math.floor((now().getTime() + 2 * HOUR) / 1000),
    });
    return `${kind}-secret-${made}.${Buffer.from(body).toString("base64url")}.end`;
  };
  const session = () => ({
    accessJwt: token("access"),
    did: "did:plc:ann",
    handle: "ann.bsky.social",
    refreshJwt: token("refresh"),
  });
  const oauth = () => ({
    access_token: token("access"),
    expires_in: 7200,
    refresh_token: token("refresh"),
  });
  /** A network that knows the key of a repeat answers with the first post. */
  const post = (entry: MadePost) => {
    const known = entry.key && posts.some((other) => other.key === entry.key);
    if (!known) {
      posts.push(entry);
    }
  };

  const routes: Record<string, (call: Call) => Answer> = {
    // Bluesky
    "/xrpc/com.atproto.server.createSession": () => ({ body: session() }),
    "/xrpc/com.atproto.server.refreshSession": () => ({ body: session() }),
    "/xrpc/com.atproto.server.deleteSession": () => ({ body: {} }),
    "/xrpc/com.atproto.repo.uploadBlob": () => ({
      body: { blob: { $type: "blob", ref: "picture" } },
    }),
    "/xrpc/com.atproto.identity.resolveHandle": () => ({
      body: { did: "did:plc:friend" },
    }),
    "/xrpc/com.atproto.repo.putRecord": (call) => {
      const body = readJson(call);
      const record = body.record as Record<string, unknown>;
      post({
        body: record,
        key: String(body.rkey),
        network: "bluesky",
        text: String(record.text),
      });
      return { body: { uri: "at://post" } };
    },
    // Mastodon
    "/api/v1/apps": () => ({
      body: { client_id: "app-id", client_secret: "app-secret" },
    }),
    "/api/v2/instance": () => ({
      body: {
        configuration: {
          media_attachments: { description_limit: 900, image_size_limit: 9e6 },
          statuses: { max_characters: 700 },
        },
      },
    }),
    "/oauth/token": () => ({ body: { access_token: token("access") } }),
    "/oauth/revoke": () => ({ body: {} }),
    "/api/v1/accounts/verify_credentials": () => ({
      body: { id: "7", username: "ann" },
    }),
    "/api/v2/media": () => ({ body: { id: "file-1" } }),
    "/api/v1/statuses": (call) => {
      const body = readJson(call);
      post({
        body,
        key: String(call.headers["idempotency-key"]),
        network: "mastodon",
        text: String(body.status),
      });
      return { body: { url: "https://mastodon.example/@ann/1" } };
    },
    // X
    "/2/oauth2/token": () => ({ body: oauth() }),
    "/2/oauth2/revoke": () => ({ body: {} }),
    "/2/users/me": () => ({ body: { data: { id: "42", username: "ann" } } }),
    "/2/media/upload/initialize": () => ({ body: { data: { id: "9" } } }),
    "/2/media/upload/9/append": () => ({ body: {} }),
    "/2/media/upload/9/finalize": () => ({ body: { data: { id: "9" } } }),
    "/2/media/metadata": () => ({ body: {} }),
    "/2/tweets": (call) => {
      const body = readJson(call);
      post({ body, key: null, network: "x", text: String(body.text) });
      return { body: { data: { id: "77" } } };
    },
    // LinkedIn
    "/oauth/v2/accessToken": () => ({
      body: { access_token: token("access"), expires_in: 5_184_000 },
    }),
    "/v2/userinfo": () => ({ body: { name: "Ann Example", sub: "li-ann" } }),
    "/rest/images": () => ({
      body: {
        value: {
          image: "urn:li:image:1",
          uploadUrl: "https://www.linkedin.com/dms-uploads/1",
        },
      },
    }),
    "/dms-uploads/1": () => ({ body: {}, headers: { etag: '"part-1"' } }),
    "/rest/posts": (call) => {
      const body = readJson(call);
      post({
        body,
        key: null,
        network: "linkedin",
        text: String(body.commentary),
      });
      return { body: {}, headers: { "x-restli-id": "urn:li:share:5" } };
    },
  };

  const server = createServer(async (request, response) => {
    const call = await readCall(request);
    calls.push(call);
    const trouble = troubles.get(call.path)?.shift();
    const answers = trouble === undefined || trouble === "lost";
    const answer =
      answers || trouble.posts ? routes[call.path]?.(call) : undefined;
    await holds.get(call.path);
    if (trouble === "lost") {
      request.socket.destroy();
      return;
    }
    const status = answer ? 200 : 404;
    response.writeHead(trouble?.status ?? status, {
      "Content-Type": "application/json",
      ...answer?.headers,
    });
    response.end(JSON.stringify(trouble ? (trouble.body ?? {}) : answer?.body));
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    calls,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
    /** Goes to the local server, whatever host the address names. */
    fetch: Object.assign(
      (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
        const url = new URL(String(input));
        const headers = new Headers(init?.headers);
        headers.set("x-fake-host", url.host);
        return fetch(`${origin}${url.pathname}${url.search}`, {
          ...init,
          headers,
        });
      },
      { preconnect: fetch.preconnect }
    ),
    /** Lets requests to an address wait until the returned function runs. */
    hold: (path: string) => {
      let open: () => void = () => undefined;
      holds.set(
        path,
        new Promise((resolve) => {
          open = resolve;
        })
      );
      return () => {
        holds.delete(path);
        open();
      };
    },
    origin,
    posts,
    /** How often an address was asked. */
    sent: (path: string) => calls.filter((call) => call.path === path).length,
    trouble: (path: string, ...next: Trouble[]) => {
      troubles.set(path, [...(troubles.get(path) ?? []), ...next]);
    },
  };
}

export type FakeNetworks = Awaited<ReturnType<typeof startFakeNetworks>>;
