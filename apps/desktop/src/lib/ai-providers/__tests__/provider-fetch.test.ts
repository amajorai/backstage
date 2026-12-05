import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PROVIDERS } from "../catalog";
import { CUSTOM_ENDPOINT_ENTRY } from "../keys";
import {
  checkProviderUrl,
  createAllowCustomEndpoint,
  createProviderFetch,
  customEndpointOrigin,
  LOCAL_ORIGINS,
  PROVIDER_HOSTS,
  ProviderFetchError,
  type ProviderRequestPayload,
  type ProviderResponseHead,
  type ProviderTransport,
  readApprovedCustomOrigin,
} from "../provider-fetch";
import { resolveBaseUrl } from "../sdk";

// Not a real key. It only has to be findable in anything that leaks it.
const SECRET = "sk-test-FETCH-0123456789-not-a-real-key";

const RUST_DIR = join(import.meta.dir, "../../../../src-tauri/src");
const RUST_SOURCE = readFileSync(join(RUST_DIR, "provider_http.rs"), "utf8");

interface SharedCases {
  cases: { kind: "provider" | "local" | "custom" | null; url: string }[];
  customOrigin: string;
}
const SHARED: SharedCases = JSON.parse(
  readFileSync(join(RUST_DIR, "provider_http_cases.json"), "utf8")
);

/** The string list of a Rust `const NAME: &[&str] = &[ ... ];`. */
const rustList = (name: string): string[] => {
  const start = RUST_SOURCE.indexOf(`const ${name}: &[&str] = &[`);
  if (start < 0) {
    throw new Error(`no Rust list ${name}`);
  }
  const end = RUST_SOURCE.indexOf("];", start);
  const body = RUST_SOURCE.slice(RUST_SOURCE.indexOf("&[", start + 20), end);
  return [...body.matchAll(/"([^"]*)"/g)].map((match) => match[1]);
};

const encoder = new TextEncoder();
const bytes = (text: string): Uint8Array => encoder.encode(text);

interface FakeTransportOptions {
  /** Body pieces handed out by `read`, then the end. */
  chunks?: Uint8Array[];
  head?: Partial<ProviderResponseHead>;
  /** Makes `read` fail once this many pieces were read. */
  readFailsAfter?: number;
  readFailure?: unknown;
  sendFailure?: unknown;
}

const fakeTransport = (options: FakeTransportOptions = {}) => {
  const sent: ProviderRequestPayload[] = [];
  const cancelled: string[] = [];
  let reads = 0;
  const queue = [...(options.chunks ?? [])];
  const transport: ProviderTransport = {
    send: (request) => {
      sent.push(request);
      if (options.sendFailure !== undefined) {
        return Promise.reject(options.sendFailure);
      }
      return Promise.resolve({
        status: 200,
        statusText: "OK",
        headers: [["content-type", "application/json"]],
        ...options.head,
      });
    },
    read: () => {
      if (
        options.readFailsAfter !== undefined &&
        reads >= options.readFailsAfter
      ) {
        return Promise.reject(
          options.readFailure ?? "provider_http:network"
        );
      }
      reads += 1;
      return Promise.resolve(queue.shift() ?? null);
    },
    cancel: (id) => {
      cancelled.push(id);
      return Promise.resolve();
    },
  };
  return { transport, sent, cancelled, readCount: () => reads };
};

const makeFetch = (
  options: FakeTransportOptions = {},
  approved: string | null = null
) => {
  const fake = fakeTransport(options);
  let next = 0;
  const providerFetch = createProviderFetch({
    transport: fake.transport,
    approvedCustomOrigin: () => Promise.resolve(approved),
    newId: () => {
      next += 1;
      return `req-${next}`;
    },
  });
  return { ...fake, providerFetch };
};

const caught = async (work: () => Promise<unknown>): Promise<unknown> => {
  try {
    await work();
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
};

const everythingIn = (error: unknown): string => {
  if (!(error instanceof Error)) {
    return String(error);
  }
  return [
    error.name,
    error.message,
    error.stack ?? "",
    JSON.stringify(error),
    Object.getOwnPropertyNames(error)
      .map((name) => String((error as unknown as Record<string, unknown>)[name]))
      .join("\n"),
  ].join("\n");
};

describe("host allow list", () => {
  test("the shared cases are classified here as in the Rust test", () => {
    expect(SHARED.cases.length).toBeGreaterThan(40);
    for (const entry of SHARED.cases) {
      const verdict = checkProviderUrl(entry.url, SHARED.customOrigin);
      const got = verdict.ok ? verdict.kind : null;
      expect(`${entry.url} => ${got}`).toBe(`${entry.url} => ${entry.kind}`);
    }
  });

  test("the Rust allow list is the same list", () => {
    expect(rustList("PROVIDER_HOSTS")).toEqual([...PROVIDER_HOSTS]);
    expect(rustList("LOCAL_ORIGINS")).toEqual([...LOCAL_ORIGINS]);
    expect(RUST_SOURCE).toContain(
      `const CUSTOM_ENDPOINT_ENTRY: &str = "${CUSTOM_ENDPOINT_ENTRY}";`
    );
  });

  test("every provider of the catalog can be reached at its own API root", () => {
    const endpoints = {
      azure: { resourceName: "my-resource" },
      bedrock: { region: "eu-central-1" },
    };
    for (const provider of PROVIDERS) {
      if (provider.id === "custom") {
        continue;
      }
      const baseUrl = resolveBaseUrl(provider, endpoints);
      expect(baseUrl).not.toBeNull();
      const verdict = checkProviderUrl(`${baseUrl}/models`, null);
      expect(`${provider.id}: ${verdict.ok}`).toBe(`${provider.id}: true`);
      if (verdict.ok) {
        expect(verdict.kind).toBe(
          provider.authKind === "local" ? "local" : "provider"
        );
      }
    }
  });

  test("an Azure resource or Bedrock region typed to point elsewhere is refused", () => {
    const azure = PROVIDERS.find((provider) => provider.id === "azure");
    const bedrock = PROVIDERS.find((provider) => provider.id === "bedrock");
    if (!(azure && bedrock)) {
      throw new Error("catalog lost azure or bedrock");
    }
    for (const resourceName of [
      "evil.example/x#",
      "evil.example:443/x?",
      "a.b",
      "x@evil.example/",
    ]) {
      const baseUrl = resolveBaseUrl(azure, { azure: { resourceName } });
      expect(checkProviderUrl(`${baseUrl}/models`, null).ok).toBe(false);
    }
    for (const region of [
      "us-east-1.evil.example/x#",
      "evil.example/#",
      "us-east-1@evil.example/",
    ]) {
      const baseUrl = resolveBaseUrl(bedrock, { bedrock: { region } });
      expect(checkProviderUrl(`${baseUrl}/model/m/converse`, null).ok).toBe(
        false
      );
    }
  });

  test("a refusal names the host and nothing else of the address", () => {
    const verdict = checkProviderUrl(
      `https://evil.example/v1/models?key=${SECRET}`,
      null
    );
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) {
      expect(verdict.reason).toContain("evil.example");
      expect(verdict.reason).not.toContain(SECRET);
      expect(verdict.reason).not.toContain("/v1/models");
    }
  });
});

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
        const names = probe.sent[0].headers.map(([name]) =>
          name.toLowerCase()
        );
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
    const response = await providerFetch("https://api.openai.com/v1/responses", {
      method: "POST",
      body: "{}",
    });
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
    const response = await providerFetch("https://api.openai.com/v1/responses", {
      method: "POST",
      body: "{}",
      signal: controller.signal,
    });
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
    const cases: [unknown, string][] = [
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

  test("address rules: https anywhere, plain http only on this computer", () => {
    const allowed: [string, string][] = [
      ["https://llm.example.com/v1", "https://llm.example.com"],
      ["  https://llm.example.com:8443/v1/  ", "https://llm.example.com:8443"],
      ["https://192.168.1.20/v1", "https://192.168.1.20"],
      ["http://localhost:8080/v1", "http://localhost:8080"],
      ["http://127.0.0.1:5000", "http://127.0.0.1:5000"],
      ["http://[::1]:8000/v1", "http://[::1]:8000"],
    ];
    for (const [input, origin] of allowed) {
      expect(customEndpointOrigin(input)).toEqual({ ok: true, origin });
    }
    const refused = [
      "",
      "   ",
      "llm.example.com/v1",
      "http://llm.example.com/v1",
      "http://192.168.1.20:8080/v1",
      "http://localhost.evil.example/v1",
      "ftp://llm.example.com/v1",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "https://user:pass@llm.example.com/v1",
      "https://user@llm.example.com/v1",
      "https://llm.example.com/v1?key=abc",
      "https://llm.example.com/v1#x",
      `https://llm.example.com/${"a".repeat(2100)}`,
    ];
    for (const input of refused) {
      const verdict = customEndpointOrigin(input);
      expect(`${input.slice(0, 40)} => ${verdict.ok}`).toBe(
        `${input.slice(0, 40)} => false`
      );
    }
  });

  const fakeStorage = (initial: Record<string, string> = {}) => {
    const entries = new Map<string, string>(Object.entries(initial));
    const invoke = (command: string, args: Record<string, unknown>) => {
      const name = String(args.key);
      if (command === "secure_storage_retrieve") {
        return Promise.resolve(entries.get(name) ?? null);
      }
      if (command === "secure_storage_store") {
        entries.set(name, String(args.value));
        return Promise.resolve(null);
      }
      return Promise.reject(new Error(`unexpected ${command}`));
    };
    return { entries, invoke };
  };

  const asker = (answer: boolean | Error) => {
    const asked: string[] = [];
    const confirm = (origin: string) => {
      asked.push(origin);
      return answer instanceof Error
        ? Promise.reject(answer)
        : Promise.resolve(answer);
    };
    return { asked, confirm };
  };

  test("the user is asked for a new origin, and a yes is remembered", async () => {
    const storage = fakeStorage();
    const user = asker(true);
    const allow = createAllowCustomEndpoint({
      storage: storage.invoke,
      confirm: user.confirm,
    });
    expect(await allow("https://llm.example.com/v1")).toEqual({ ok: true });
    expect(user.asked).toEqual(["https://llm.example.com"]);
    expect(storage.entries.get(CUSTOM_ENDPOINT_ENTRY)).toBe(
      "https://llm.example.com"
    );
    // Same origin, other path: no second question.
    expect(await allow("https://llm.example.com/other/v1/")).toEqual({
      ok: true,
    });
    expect(user.asked).toHaveLength(1);
    // What was stored is what the transport then accepts.
    expect(await readApprovedCustomOrigin(storage.invoke)).toBe(
      "https://llm.example.com"
    );
  });

  test("a no, a closed dialog or a failing dialog allows nothing", async () => {
    for (const answer of [false, new Error("dialog failed")]) {
      const storage = fakeStorage();
      const user = asker(answer);
      const allow = createAllowCustomEndpoint({
        storage: storage.invoke,
        confirm: user.confirm,
      });
      const verdict = await allow("https://llm.example.com/v1");
      expect(verdict.ok).toBe(false);
      expect(user.asked).toEqual(["https://llm.example.com"]);
      expect(storage.entries.has(CUSTOM_ENDPOINT_ENTRY)).toBe(false);
    }
  });

  test("only a real yes counts", async () => {
    const storage = fakeStorage();
    const allow = createAllowCustomEndpoint({
      storage: storage.invoke,
      confirm: () => Promise.resolve("yes" as unknown as boolean),
    });
    expect((await allow("https://llm.example.com/v1")).ok).toBe(false);
    expect(storage.entries.size).toBe(0);
  });

  test("a changed origin is asked again and replaces the old one", async () => {
    const storage = fakeStorage({
      [CUSTOM_ENDPOINT_ENTRY]: "https://llm.example.com",
    });
    const user = asker(true);
    const allow = createAllowCustomEndpoint({
      storage: storage.invoke,
      confirm: user.confirm,
    });
    await allow("https://llm.example.com:8443/v1");
    expect(user.asked).toEqual(["https://llm.example.com:8443"]);
    expect(storage.entries.get(CUSTOM_ENDPOINT_ENTRY)).toBe(
      "https://llm.example.com:8443"
    );
  });

  test("an address that breaks the rules is refused without asking", async () => {
    const storage = fakeStorage();
    const user = asker(true);
    const allow = createAllowCustomEndpoint({
      storage: storage.invoke,
      confirm: user.confirm,
    });
    for (const input of [
      "http://llm.example.com/v1",
      "https://user:pass@llm.example.com/v1",
      "not an address",
    ]) {
      const verdict = await allow(input);
      expect(verdict.ok).toBe(false);
    }
    expect(user.asked).toEqual([]);
    expect(storage.entries.size).toBe(0);
  });

  test("a provider's own host needs no question and stores nothing", async () => {
    const storage = fakeStorage();
    const user = asker(false);
    const allow = createAllowCustomEndpoint({
      storage: storage.invoke,
      confirm: user.confirm,
    });
    expect(await allow("https://api.openai.com/v1")).toEqual({ ok: true });
    expect(await allow("http://localhost:11434/v1")).toEqual({ ok: true });
    expect(user.asked).toEqual([]);
    expect(storage.entries.size).toBe(0);
  });

  test("when the permission cannot be saved, the endpoint is not allowed", async () => {
    const user = asker(true);
    const allow = createAllowCustomEndpoint({
      storage: (command) =>
        command === "secure_storage_retrieve"
          ? Promise.resolve(null)
          : Promise.reject(new Error("Secure storage not initialized")),
      confirm: user.confirm,
    });
    const verdict = await allow("https://llm.example.com/v1");
    expect(verdict.ok).toBe(false);

    const unreadable = createAllowCustomEndpoint({
      storage: () => Promise.reject(new Error("Secure storage not initialized")),
      confirm: user.confirm,
    });
    expect((await unreadable("https://llm.example.com/v1")).ok).toBe(false);
    // Nobody is asked when the answer could not be kept anyway.
    expect(user.asked).toEqual(["https://llm.example.com"]);
  });

  test("a stored value that is not a clean origin counts as no permission", async () => {
    for (const stored of [
      "https://llm.example.com/v1",
      "http://llm.example.com",
      "llm.example.com",
      "https://user@llm.example.com",
      "",
    ]) {
      const storage = fakeStorage({ [CUSTOM_ENDPOINT_ENTRY]: stored });
      expect(await readApprovedCustomOrigin(storage.invoke)).toBeNull();
    }
  });
});
