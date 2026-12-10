// The window's side of the Hugging Face commands (`src-tauri/src/hf`): the
// arguments each command gets, progress, cancel, reading a cached file back
// in pieces, the streamed `fetch` for the Uhm SDK, and the plain messages
// for Rust's fixed error codes.
import { describe, expect, test } from "bun:test";
import {
  createHfClient,
  HF_READ_BYTES,
  type HfDownloadOptions,
  HfError,
  type HfTransport,
  hfErrorMessage,
  isHfCancelled,
  isHfUrl,
  toHfError,
} from "@/lib/hf-download";

/** The shape Rust accepts for a download id (`hf/jobs.rs`). */
const JOB_ID = /^[A-Za-z0-9_-]{1,64}$/;

const MODEL_URL =
  "https://huggingface.co/owner/repo/resolve/e5356bf6e24bdb7a269536b0e9e7869bc034b893/model.onnx";

/** Every download names its size and SHA-256 (Rust refuses one without). */
const EXPECTED = { bytes: 10, sha256: "b".repeat(64) };

interface Call {
  command: string;
  args: Record<string, unknown>;
}

type Handler = (args: Record<string, unknown>) => unknown;

/** A transport whose commands answer from `handlers`; channels deliver at once. */
const fakeTransport = (handlers: Record<string, Handler>) => {
  const calls: Call[] = [];
  const channels: ((message: unknown) => void)[] = [];
  const transport: HfTransport = {
    invoke: <T>(command: string, args: Record<string, unknown>) => {
      calls.push({ command, args });
      const handler = handlers[command];
      if (!handler) {
        return Promise.reject(new Error(`unexpected command ${command}`));
      }
      try {
        return Promise.resolve(handler(args) as T);
      } catch (error) {
        return Promise.reject(error);
      }
    },
    channel: <T>(onMessage: (message: T) => void) => {
      channels.push(onMessage as (message: unknown) => void);
      return { channel: channels.length - 1 };
    },
  };
  const send = (message: unknown) => {
    for (const deliver of channels) {
      deliver(message);
    }
  };
  return { calls, send, transport };
};

const bytes = (...values: number[]) => new Uint8Array(values).buffer;

describe("hfDownload", () => {
  test("sends a fresh job id, the URL, the expected file and a channel", async () => {
    const fake = fakeTransport({ hf_download: () => 42 });
    const client = createHfClient(fake.transport);
    const expected = { bytes: 42, sha256: "a".repeat(64) };
    expect(await client.download({ url: MODEL_URL, expected })).toBe(42);
    const [call] = fake.calls;
    expect(call.command).toBe("hf_download");
    expect(Object.keys(call.args).sort()).toEqual([
      "expected",
      "id",
      "onProgress",
      "url",
    ]);
    expect(call.args.url).toBe(MODEL_URL);
    expect(call.args.expected).toEqual(expected);
    expect(String(call.args.id)).toMatch(JOB_ID);
  });

  test("a download with no expected file is refused as a bad request", async () => {
    const fake = fakeTransport({
      // What Rust answers when `expected` is missing (`hf/download.rs`).
      hf_download: (args) =>
        args.expected ? 1 : Promise.reject("hf:bad_request"),
    });
    const error = await createHfClient(fake.transport)
      // A caller outside TypeScript's checks, such as an injected script.
      .download({ url: MODEL_URL } as unknown as HfDownloadOptions)
      .catch((caught: unknown) => caught);
    expect((error as HfError).code).toBe("hf:bad_request");
    expect(fake.calls[0].args.expected).toBeUndefined();
  });

  test("a full model cache has its own message", () => {
    expect(hfErrorMessage("hf:cache_full")).toContain("model folder is full");
  });

  test("passes progress from Rust to the caller", async () => {
    const handlers: Record<string, Handler> = {};
    const fake = fakeTransport(handlers);
    handlers.hf_download = () => {
      fake.send({ received: 5, total: 10 });
      fake.send({ received: 10, total: 10 });
      return 10;
    };
    const seen: unknown[] = [];
    await createHfClient(fake.transport).download({
      url: MODEL_URL,
      expected: EXPECTED,
      onProgress: (progress) => seen.push(progress),
    });
    expect(seen).toEqual([
      { received: 5, total: 10 },
      { received: 10, total: 10 },
    ]);
  });

  test("an abort cancels the job by its id and reports a cancel", async () => {
    const controller = new AbortController();
    const fake = fakeTransport({
      hf_cancel: () => undefined,
      hf_download: () => {
        controller.abort();
        return Promise.reject("hf:cancelled");
      },
    });
    const download = createHfClient(fake.transport).download({
      url: MODEL_URL,
      expected: EXPECTED,
      signal: controller.signal,
    });
    const error = await download.catch((caught: unknown) => caught);
    expect(isHfCancelled(error)).toBe(true);
    const id = fake.calls[0].args.id;
    expect(fake.calls[1]).toEqual({ command: "hf_cancel", args: { id } });
  });

  test("progress after an abort cancels again and is not shown", async () => {
    const controller = new AbortController();
    const seen: unknown[] = [];
    const handlers: Record<string, Handler> = {
      hf_cancel: () => undefined,
    };
    const fake = fakeTransport(handlers);
    handlers.hf_download = () => {
      controller.abort();
      fake.send({ received: 1, total: 2 });
      return 2;
    };
    const error = await createHfClient(fake.transport)
      .download({
        url: MODEL_URL,
        expected: EXPECTED,
        signal: controller.signal,
        onProgress: (progress) => seen.push(progress),
      })
      .catch((caught: unknown) => caught);
    expect(isHfCancelled(error)).toBe(true);
    expect(seen).toEqual([]);
    expect(
      fake.calls.filter((call) => call.command === "hf_cancel").length
    ).toBe(2);
  });

  test("an already aborted signal sends nothing", async () => {
    const fake = fakeTransport({});
    const controller = new AbortController();
    controller.abort();
    const error = await createHfClient(fake.transport)
      .download({
        url: MODEL_URL,
        expected: EXPECTED,
        signal: controller.signal,
      })
      .catch((caught: unknown) => caught);
    expect(isHfCancelled(error)).toBe(true);
    expect(fake.calls).toEqual([]);
  });

  test("a Rust error code becomes an HfError with a plain message", async () => {
    const fake = fakeTransport({
      // Tauri rejects with the command's error string.
      hf_download: () => Promise.reject("hf:mismatch"),
    });
    const error = await createHfClient(fake.transport)
      .download({ url: MODEL_URL, expected: EXPECTED })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(HfError);
    expect((error as HfError).code).toBe("hf:mismatch");
    expect((error as HfError).message).toContain("incomplete or damaged");
  });
});

describe("the model cache", () => {
  test("hfCached asks with the URL and the size", async () => {
    const fake = fakeTransport({ hf_cached: () => true });
    const client = createHfClient(fake.transport);
    expect(await client.cached(MODEL_URL, 7)).toBe(true);
    expect(await client.cached(MODEL_URL)).toBe(true);
    expect(fake.calls.map((call) => call.args)).toEqual([
      { url: MODEL_URL, bytes: 7 },
      { url: MODEL_URL, bytes: null },
    ]);
  });

  test("hfReadBlob reads a big file in bounded pieces", async () => {
    const size = HF_READ_BYTES * 2 + 3;
    const fake = fakeTransport({
      hf_read: (args) => new ArrayBuffer(Number(args.length)),
    });
    const blob = await createHfClient(fake.transport).readBlob(MODEL_URL, size);
    expect(blob.size).toBe(size);
    expect(fake.calls.map((call) => call.args)).toEqual([
      { url: MODEL_URL, offset: 0, length: HF_READ_BYTES },
      { url: MODEL_URL, offset: HF_READ_BYTES, length: HF_READ_BYTES },
      { url: MODEL_URL, offset: HF_READ_BYTES * 2, length: 3 },
    ]);
  });

  test("hfReadBlob stops at a file shorter than expected", async () => {
    const fake = fakeTransport({ hf_read: () => new ArrayBuffer(0) });
    const error = await createHfClient(fake.transport)
      .readBlob(MODEL_URL, 10)
      .catch((caught: unknown) => caught);
    expect((error as HfError).code).toBe("hf:missing");
  });

  test("hfCacheDelete names the repo", async () => {
    const fake = fakeTransport({ hf_cache_delete: () => undefined });
    await createHfClient(fake.transport).cacheDelete("owner/repo");
    expect(fake.calls).toEqual([
      { command: "hf_cache_delete", args: { repo: "owner/repo" } },
    ]);
  });
});

describe("hfFetch", () => {
  test("streams the body piece by piece without the end markers", async () => {
    const pieces = [bytes(1, 2, 0), bytes(3, 0), bytes(1)];
    const fake = fakeTransport({
      hf_stream_open: () => ({
        status: 200,
        contentLength: 3,
        contentType: "application/octet-stream",
      }),
      hf_stream_read: () => pieces.shift(),
    });
    const response = await createHfClient(fake.transport).fetch(MODEL_URL);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-length")).toBe("3");
    expect(response.headers.get("content-type")).toBe(
      "application/octet-stream"
    );
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([
      1, 2, 3,
    ]);
    const id = fake.calls[0].args.id;
    expect(fake.calls[0].args).toEqual({ id, url: MODEL_URL });
    expect(fake.calls.slice(1).map((call) => call.args)).toEqual([
      { id },
      { id },
      { id },
    ]);
  });

  test("an answer that is not a success has no body and frees the id", async () => {
    const fake = fakeTransport({
      hf_cancel: () => undefined,
      hf_stream_open: () => ({
        status: 404,
        contentLength: null,
        contentType: null,
      }),
    });
    const response = await createHfClient(fake.transport).fetch(MODEL_URL);
    expect(response.status).toBe(404);
    expect(response.body).toBeNull();
    expect(fake.calls.map((call) => call.command)).toEqual([
      "hf_stream_open",
      "hf_cancel",
    ]);
  });

  test("an abort while reading stops the stream in Rust", async () => {
    const controller = new AbortController();
    const fake = fakeTransport({
      hf_cancel: () => undefined,
      hf_stream_open: () => ({
        status: 200,
        contentLength: null,
        contentType: null,
      }),
      hf_stream_read: () => {
        controller.abort();
        return Promise.reject("hf:cancelled");
      },
    });
    const response = await createHfClient(fake.transport).fetch(MODEL_URL, {
      signal: controller.signal,
    });
    const outcome = await response.arrayBuffer().then(
      () => "read",
      () => "failed"
    );
    expect(outcome).toBe("failed");
    expect(fake.calls.map((call) => call.command)).toContain("hf_cancel");
  });

  test("an abort after the whole body was read cancels nothing", async () => {
    const controller = new AbortController();
    const fake = fakeTransport({
      hf_cancel: () => undefined,
      hf_stream_open: () => ({
        status: 200,
        contentLength: 1,
        contentType: null,
      }),
      hf_stream_read: () => bytes(7, 1),
    });
    const response = await createHfClient(fake.transport).fetch(MODEL_URL, {
      signal: controller.signal,
    });
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([7]);
    controller.abort();
    expect(fake.calls.map((call) => call.command)).not.toContain("hf_cancel");
  });

  test("a cancelled body cancels once, and a later abort adds nothing", async () => {
    const controller = new AbortController();
    const fake = fakeTransport({
      hf_cancel: () => undefined,
      hf_stream_open: () => ({
        status: 200,
        contentLength: null,
        contentType: null,
      }),
      // The first piece never comes, so the body is still open when cancelled.
      hf_stream_read: () => new Promise(() => undefined),
    });
    const response = await createHfClient(fake.transport).fetch(MODEL_URL, {
      signal: controller.signal,
    });
    await response.body?.cancel();
    controller.abort();
    const cancels = fake.calls.filter((call) => call.command === "hf_cancel");
    expect(cancels).toEqual([
      { command: "hf_cancel", args: { id: fake.calls[0].args.id } },
    ]);
  });

  test("an aborted signal sends nothing", async () => {
    const fake = fakeTransport({});
    const controller = new AbortController();
    controller.abort();
    const error = await createHfClient(fake.transport)
      .fetch(MODEL_URL, { signal: controller.signal })
      .catch((caught: unknown) => caught);
    expect((error as DOMException).name).toBe("AbortError");
    expect(fake.calls).toEqual([]);
  });
});

describe("URLs and messages", () => {
  test("isHfUrl accepts only https on exactly huggingface.co and hf.co", () => {
    expect(isHfUrl(MODEL_URL)).toBe(true);
    expect(isHfUrl("https://hf.co/x")).toBe(true);
    // Rust starts requests on these two hosts only (`hf/hosts.rs`).
    expect(isHfUrl("https://cdn-lfs.hf.co/x")).toBe(false);
    expect(isHfUrl("https://cas-bridge.xethub.hf.co/x")).toBe(false);
    expect(isHfUrl("http://huggingface.co/x")).toBe(false);
    expect(isHfUrl("https://huggingface.co.evil.com/x")).toBe(false);
    expect(isHfUrl("https://evilhuggingface.co/x")).toBe(false);
    expect(isHfUrl("not a url")).toBe(false);
  });

  test("every code has a sentence, HTTP codes keep their status", () => {
    expect(hfErrorMessage("hf:http:503")).toContain("503");
    expect(hfErrorMessage("hf:unauthorized")).toContain("401/403");
    expect(hfErrorMessage("hf:something_new")).toBe(
      "The download failed. Try again."
    );
  });

  test("only hf: codes become HfError; other errors pass through", () => {
    expect(toHfError("hf:http:404")).toBeInstanceOf(HfError);
    const other = new Error("boom");
    expect(toHfError(other)).toBe(other);
    expect(toHfError("hf:<script>")).toBe("hf:<script>");
  });
});
