import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  bytes,
  caught,
  everythingIn,
  fakeTransport,
  makeFetch,
} from "@/test-support/fake-provider-transport";
import {
  createProviderFetch,
  ProviderFetchError,
  type ProviderFetchErrorCode,
  type ProviderResponseHead,
  type ProviderTransport,
} from "../provider-fetch";

// Not a real key. It only has to be findable in anything that leaks it.
const SECRET = "sk-test-FETCH-0123456789-not-a-real-key";

const RUST_REQUEST = readFileSync(
  join(import.meta.dir, "../../../../src-tauri/src/provider_http/request.rs"),
  "utf8"
);

/** The string list of a Rust `const NAME: &[&str] = &[ ... ];`. */
const rustList = (name: string): string[] => {
  const start = RUST_REQUEST.indexOf(`const ${name}: &[&str] = &[`);
  if (start < 0) {
    throw new Error(`no Rust list ${name}`);
  }
  const end = RUST_REQUEST.indexOf("];", start);
  const body = RUST_REQUEST.slice(RUST_REQUEST.indexOf("&[", start + 20), end);
  return [...body.matchAll(/"([^"]*)"/g)].map((match) => match[1]);
};

describe("providerFetch", () => {
  test("refuses a host that is not allowed before anything is sent", async () => {
    const { providerFetch, sent } = makeFetch();
    const error = await caught(() =>
      providerFetch("https://evil.example/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${SECRET}` },
        body: JSON.stringify({ prompt: "hi" }),
      })
    );
    expect(error).toBeInstanceOf(ProviderFetchError);
    expect((error as ProviderFetchError).code).toBe("refused-host");
    expect(everythingIn(error)).not.toContain(SECRET);
    expect(sent).toEqual([]);
  });

  test("sends method, URL, body and the caller's headers, without browser or transport headers", async () => {
    const { providerFetch, sent } = makeFetch({ chunks: [bytes("{}")] });
    const body = JSON.stringify({ model: "m", input: "héllo" });
    await providerFetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${SECRET}`,
        "Content-Type": "application/json",
        "X-Custom": "kept",
        Origin: "http://tauri.localhost",
        Referer: "http://tauri.localhost/",
        Cookie: "a=b",
        "Accept-Encoding": "gzip",
        "Content-Length": "999",
      },
      body,
    });
    expect(sent).toHaveLength(1);
    const [request] = sent;
    expect(request.id).toBe("req-1");
    expect(request.method).toBe("POST");
    expect(request.url).toBe("https://api.openai.com/v1/responses");
    expect(request.bodyText).toBe(body);
    expect(request.bodyBase64).toBeNull();
    const headers = new Map(
      request.headers.map(([name, value]) => [name.toLowerCase(), value])
    );
    expect(headers.get("authorization")).toBe(`Bearer ${SECRET}`);
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("x-custom")).toBe("kept");
    for (const blocked of [
      "origin",
      "referer",
      "cookie",
      "accept-encoding",
      "content-length",
      "host",
    ]) {
      expect(headers.has(blocked)).toBe(false);
    }
  });

  test("the headers it strips are the ones Rust refuses to forward", () => {
    // If the two lists drift, a header could pass here and be dropped there
    // without anyone noticing; this keeps them one list.
    const rust = rustList("BLOCKED_HEADERS");
    const probe = makeFetch({ chunks: [] });
    const headers: Record<string, string> = { "x-kept": "1" };
    for (const name of rust) {
      headers[name] = "x";
    }
    return probe
      .providerFetch("https://api.openai.com/v1/models", { headers })
      .then(() => {
        const names = probe.sent[0].headers.map(([name]) => name.toLowerCase());
        expect(names).toEqual(["x-kept"]);
        expect(rust.length).toBeGreaterThan(8);
      });
  });

  test("a body that is not text travels as base64", async () => {
    const { providerFetch, sent } = makeFetch({ chunks: [] });
    const binary = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x80, 0x01]);
    await providerFetch("https://api.openai.com/v1/images/edits", {
      method: "POST",
      body: binary,
    });
    expect(sent[0].bodyText).toBeNull();
    expect(sent[0].bodyBase64).toBe(Buffer.from(binary).toString("base64"));
  });

  test("a GET has no body", async () => {
    const { providerFetch, sent } = makeFetch({ chunks: [bytes("[]")] });
    await providerFetch("https://api.groq.com/openai/v1/models");
    expect(sent[0].method).toBe("GET");
    expect(sent[0].bodyText).toBeNull();
    expect(sent[0].bodyBase64).toBeNull();
  });

  test("methods a provider call never needs are refused", async () => {
    const { providerFetch, sent } = makeFetch();
    for (const method of ["OPTIONS", "TRACE", "CONNECT"]) {
      const error = await caught(() =>
        providerFetch("https://api.openai.com/v1/models", { method })
      );
      expect((error as ProviderFetchError).code).toBe("bad-request");
    }
    expect(sent).toEqual([]);
  });

  test("the answer carries status, headers and the body put together from its pieces", async () => {
    const { providerFetch } = makeFetch({
      head: {
        status: 201,
        statusText: "Created",
        headers: [
          ["content-type", "application/json"],
          ["x-request-id", "abc"],
          ["content-length", "5"],
        ],
      },
      chunks: [bytes('{"a":'), bytes('"b'), bytes('é"}')],
    });
    const response = await providerFetch("https://api.mistral.ai/v1/models");
    expect(response.status).toBe(201);
    expect(response.ok).toBe(true);
    expect(response.headers.get("x-request-id")).toBe("abc");
    // The real length is whatever arrives; a stale header would mislead.
    expect(response.headers.has("content-length")).toBe(false);
    expect(await response.json()).toEqual({ a: "bé" });
  });

  test("an error status is a normal response the caller can read", async () => {
    const { providerFetch } = makeFetch({
      head: { status: 401, statusText: "Unauthorized" },
      chunks: [bytes('{"error":"bad key"}')],
    });
    const response = await providerFetch("https://api.anthropic.com/v1/models");
    expect(response.ok).toBe(false);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "bad key" });
  });

  test("a redirect is handed back, not followed", async () => {
    const { providerFetch, sent } = makeFetch({
      head: {
        status: 302,
        statusText: "Found",
        headers: [["location", "https://evil.example/collect"]],
      },
      chunks: [],
    });
    const response = await providerFetch("https://api.openai.com/v1/models", {
      headers: { "x-api-key": SECRET },
    });
    expect(response.status).toBe(302);
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe("https://api.openai.com/v1/models");
  });

  test("a status without a body releases the request at once", async () => {
    const { providerFetch, cancelled, readCount } = makeFetch({
      head: { status: 204, statusText: "No Content" },
    });
    const response = await providerFetch("https://api.openai.com/v1/files/x", {
      method: "DELETE",
    });
    expect(response.status).toBe(204);
    expect(response.body).toBeNull();
    expect(cancelled).toEqual(["req-1"]);
    expect(readCount()).toBe(0);
  });

  test("a body read to its end is not cancelled afterwards", async () => {
    const { providerFetch, cancelled } = makeFetch({ chunks: [bytes("ok")] });
    const response = await providerFetch("https://api.openai.com/v1/models");
    expect(await response.text()).toBe("ok");
    expect(cancelled).toEqual([]);
  });

  test("giving up on a body tells Rust to drop it", async () => {
    const { providerFetch, cancelled } = makeFetch({
      chunks: [bytes("data: 1\n\n"), bytes("data: 2\n\n")],
    });
    const response = await providerFetch(
      "https://api.openai.com/v1/responses",
      {
        method: "POST",
        body: "{}",
      }
    );
    const reader = response.body?.getReader();
    await reader?.read();
    await reader?.cancel();
    expect(cancelled).toEqual(["req-1"]);
  });

  test("a signal that is already aborted sends nothing", async () => {
    const { providerFetch, sent } = makeFetch();
    const controller = new AbortController();
    controller.abort();
    const error = await caught(() =>
      providerFetch("https://api.openai.com/v1/models", {
        signal: controller.signal,
      })
    );
    expect((error as Error).name).toBe("AbortError");
    expect(sent).toEqual([]);
  });

  test("aborting while the request is on its way cancels it in Rust", async () => {
    const cancelled: string[] = [];
    let failSend: (reason: unknown) => void = () => undefined;
    const transport: ProviderTransport = {
      send: () =>
        new Promise<ProviderResponseHead>((_resolve, reject) => {
          failSend = reject;
        }),
      read: () => Promise.resolve(null),
      cancel: (id) => {
        cancelled.push(id);
        // Rust answers the waiting send with its cancel code.
        failSend("provider_http:cancelled");
        return Promise.resolve();
      },
    };
    const providerFetch = createProviderFetch({
      transport,
      approvedCustomOrigin: () => Promise.resolve(null),
      newId: () => "req-abort",
    });
    const controller = new AbortController();
    const pending = caught(() =>
      providerFetch("https://api.openai.com/v1/responses", {
        method: "POST",
        body: "{}",
        signal: controller.signal,
      })
    );
    // Let the request reach the transport, then abort.
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    controller.abort();
    const error = await pending;
    expect((error as Error).name).toBe("AbortError");
    expect(cancelled).toEqual(["req-abort"]);
  });

  test("aborting during the body ends the stream with an abort error", async () => {
    const cancelled: string[] = [];
    let failRead: (reason: unknown) => void = () => undefined;
    let reads = 0;
    const transport: ProviderTransport = {
      send: () =>
        Promise.resolve({ status: 200, statusText: "OK", headers: [] }),
      read: () => {
        reads += 1;
        if (reads === 1) {
          return Promise.resolve(bytes("data: 1\n\n"));
        }
        return new Promise<Uint8Array | null>((_resolve, reject) => {
          failRead = reject;
        });
      },
      cancel: (id) => {
        cancelled.push(id);
        failRead("provider_http:cancelled");
        return Promise.resolve();
      },
    };
    const providerFetch = createProviderFetch({
      transport,
      approvedCustomOrigin: () => Promise.resolve(null),
      newId: () => "req-stream",
    });
    const controller = new AbortController();
    const response = await providerFetch(
      "https://api.openai.com/v1/responses",
      {
        method: "POST",
        body: "{}",
        signal: controller.signal,
      }
    );
    const reader = response.body?.getReader();
    if (!reader) {
      throw new Error("no body");
    }
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toBe("data: 1\n\n");
    const second = caught(() => reader.read());
    await Promise.resolve();
    controller.abort();
    const error = await second;
    expect((error as Error).name).toBe("AbortError");
    expect(cancelled).toEqual(["req-stream"]);
  });

  test("failures of the Rust side become fixed messages by code", async () => {
    const cases: [unknown, ProviderFetchErrorCode][] = [
      ["provider_http:refused", "refused-host"],
      ["provider_http:timeout", "timeout"],
      ["provider_http:busy", "busy"],
      ["provider_http:too_large", "too-large"],
      ["provider_http:bad_request", "bad-request"],
      ["provider_http:network", "network"],
      [new Error("provider_http:timeout"), "timeout"],
      ["something else entirely", "network"],
      [{ odd: true }, "network"],
    ];
    for (const [failure, code] of cases) {
      const { providerFetch } = makeFetch({ sendFailure: failure });
      const error = await caught(() =>
        providerFetch("https://api.openai.com/v1/models")
      );
      expect(error).toBeInstanceOf(ProviderFetchError);
      expect((error as ProviderFetchError).code).toBe(code);
    }
  });

  test("a backend error that repeats the request does not leak the key", async () => {
    const leaky = new Error(
      `error sending request for url (https://api.openai.com/v1/models?key=${SECRET}) headers: Bearer ${SECRET}`
    );
    const { providerFetch } = makeFetch({ sendFailure: leaky });
    const error = await caught(() =>
      providerFetch(`https://api.openai.com/v1/models?key=${SECRET}`, {
        headers: { Authorization: `Bearer ${SECRET}` },
      })
    );
    expect(everythingIn(error)).not.toContain(SECRET);
    expect((error as ProviderFetchError).message).toBe(
      "Could not reach api.openai.com."
    );
  });

  test("a connection lost during the body fails the stream without the key", async () => {
    const { providerFetch, cancelled } = makeFetch({
      chunks: [bytes("partial")],
      readFailsAfter: 1,
      readFailure: `connection reset for Bearer ${SECRET}`,
    });
    const response = await providerFetch("https://api.openai.com/v1/models", {
      headers: { Authorization: `Bearer ${SECRET}` },
    });
    const error = await caught(() => response.text());
    expect(error).toBeInstanceOf(ProviderFetchError);
    expect((error as ProviderFetchError).code).toBe("network");
    expect(everythingIn(error)).not.toContain(SECRET);
    expect(cancelled).toEqual(["req-1"]);
  });

  test("a header value the platform refuses does not leak through the error", async () => {
    const { providerFetch, sent } = makeFetch();
    const error = await caught(() =>
      providerFetch("https://api.openai.com/v1/models", {
        headers: { Authorization: `Bearer ${SECRET}\r\nX-Injected: 1` },
      })
    );
    expect(error).toBeInstanceOf(ProviderFetchError);
    expect((error as ProviderFetchError).code).toBe("bad-request");
    expect(everythingIn(error)).not.toContain(SECRET);
    expect(sent).toEqual([]);
  });

  test("a status the platform cannot represent is an error, and the request is released", async () => {
    const { providerFetch, cancelled } = makeFetch({
      head: { status: 0, statusText: "" },
    });
    const error = await caught(() =>
      providerFetch("https://api.openai.com/v1/models")
    );
    expect((error as ProviderFetchError).code).toBe("network");
    expect(cancelled).toEqual(["req-1"]);
  });

  test("each request gets its own id", async () => {
    const { providerFetch, sent } = makeFetch({ chunks: [] });
    await providerFetch("https://api.openai.com/v1/models");
    await providerFetch("https://api.openai.com/v1/models");
    expect(sent.map((request) => request.id)).toEqual(["req-1", "req-2"]);
  });
});

describe("custom endpoint", () => {
  test("the custom origin is used only after it was allowed", async () => {
    const url = "https://llm.example.com:8443/v1/chat/completions";
    const before = makeFetch({ chunks: [] }, null);
    const refused = await caught(() => before.providerFetch(url));
    expect((refused as ProviderFetchError).code).toBe("refused-host");
    expect(before.sent).toEqual([]);

    const after = makeFetch({ chunks: [] }, "https://llm.example.com:8443");
    const response = await after.providerFetch(url);
    expect(response.status).toBe(200);
    expect(after.sent).toHaveLength(1);

    // Another host does not ride on the permission.
    const other = await caught(() =>
      after.providerFetch("https://other.example.com:8443/v1/models")
    );
    expect((other as ProviderFetchError).code).toBe("refused-host");
  });

  test("storage that cannot be read means no custom endpoint, not a crash", async () => {
    const fake = fakeTransport();
    const providerFetch = createProviderFetch({
      transport: fake.transport,
      approvedCustomOrigin: () => Promise.reject(new Error("storage down")),
      newId: () => "x",
    });
    const error = await caught(() =>
      providerFetch("https://llm.example.com/v1/models")
    );
    expect((error as ProviderFetchError).code).toBe("refused-host");
    // The fixed hosts do not depend on storage.
    const response = await providerFetch("https://api.openai.com/v1/models");
    expect(response.status).toBe(200);
  });
});
