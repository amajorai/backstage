// Hugging Face files for the window, through Rust (`src-tauri/src/hf`).
//
// The window's CSP has no Hugging Face host: a script injected into the page
// cannot reach Hugging Face with a token of its own. Rust only requests
// `huggingface.co` and `hf.co` over https, follows redirects only within
// those two domains, and answers with fixed error codes (`hf:...`) that
// `hfErrorMessage` turns into plain sentences.
//
// - `hfDownload` keeps a file pinned to a commit in the app's model cache,
//   checked against its size and SHA-256 (both required), with progress and
//   cancel. Rust bounds the whole cache (`hf:cache_full`).
// - `hfReadBlob` reads a cached file back; `hfCached` and `hfCacheDelete`
//   manage the cache.
// - `hfFetch` is a `fetch` for one Hugging Face URL whose body is streamed
//   from Rust and stored nowhere (the Uhm SDK, `desert-ant.ts`).

import { Channel, invoke } from "@tauri-apps/api/core";

export interface HfExpectedFile {
  bytes: number;
  /** Lowercase hex. */
  sha256: string;
}

export interface HfProgress {
  received: number;
  total: number | null;
}

interface HfStreamHead {
  status: number;
  contentLength: number | null;
  contentType: string | null;
}

/** The two Tauri calls this module makes, replaceable in tests. */
export interface HfTransport {
  invoke: <T>(command: string, args: Record<string, unknown>) => Promise<T>;
  channel: <T>(onMessage: (message: T) => void) => unknown;
}

const tauriTransport: HfTransport = {
  invoke: (command, args) => invoke(command, args),
  channel: (onMessage) => new Channel(onMessage),
};

/** Largest piece `hf_read` hands out (as in `hf/mod.rs`). */
export const HF_READ_BYTES = 32 * 1024 * 1024;

/** Last byte of an `hf_stream_read` piece (as in `hf/stream.rs`). */
const END_OF_BODY = 1;

/** Answers that carry no body (`Response` refuses one). */
const NULL_BODY_STATUSES = new Set([101, 103, 204, 205, 304]);

/** The hosts a request may start at (`START_HOSTS` in `hf/hosts.rs`). */
const HF_HOSTS = ["huggingface.co", "hf.co"];

const CODE = /^hf:[a-z_]+(?::\d{3})?$/;

const MESSAGES: Record<string, string> = {
  "hf:refused": "The download address is not on Hugging Face.",
  "hf:bad_request": "The download request was not valid.",
  "hf:not_cacheable": "The download request was not valid.",
  "hf:busy": "This file is already being downloaded. Wait for it to finish.",
  "hf:cancelled": "Cancelled",
  "hf:network":
    "The download failed. Check the internet connection and try again.",
  "hf:timeout": "Hugging Face did not answer in time. Try again.",
  "hf:unauthorized": "Hugging Face refused the download (401/403).",
  "hf:mismatch":
    "The downloaded file is incomplete or damaged. Try the download again.",
  "hf:too_large": "The file is larger than expected.",
  "hf:cache_full":
    "The model folder is full. Delete a model in Settings, then try again.",
  "hf:storage":
    "The model folder could not be written. Check the free disk space.",
  "hf:missing": "The model file is not on this PC. Download it again.",
  "hf:gone": "The download stopped. Try again.",
  "hf:invalid_token":
    "That does not look like a Hugging Face token. Copy it again from huggingface.co.",
};

/** A failed Hugging Face command, with its fixed code. */
export class HfError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(hfErrorMessage(code));
    this.name = "HfError";
    this.code = code;
  }
}

/** A plain sentence for an `hf:` code. */
export function hfErrorMessage(code: string): string {
  const status = code.startsWith("hf:http:") ? code.slice(8) : null;
  if (status) {
    return `Hugging Face answered HTTP ${status}. Try again later.`;
  }
  return MESSAGES[code] ?? "The download failed. Try again.";
}

/** The `HfError` for a rejected command; any other error unchanged. */
export function toHfError(error: unknown): unknown {
  return typeof error === "string" && CODE.test(error)
    ? new HfError(error)
    : error;
}

export const isHfCancelled = (error: unknown): boolean =>
  error instanceof HfError && error.code === "hf:cancelled";

/**
 * True for a URL Rust will start a request at: https on exactly one of
 * `HF_HOSTS` (checked again there). Subdomains are only redirect targets.
 */
export function isHfUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && HF_HOSTS.includes(parsed.hostname);
  } catch {
    return false;
  }
}

/** A job id `hf_cancel` can name: letters, digits and `-`, under 64. */
const newJobId = (): string => `hf-${crypto.randomUUID()}`;

export interface HfDownloadOptions {
  url: string;
  /** Required: Rust refuses a download without it (`hf:bad_request`). */
  expected: HfExpectedFile;
  onProgress?: (progress: HfProgress) => void;
  signal?: AbortSignal;
}

export interface HfClient {
  download: (options: HfDownloadOptions) => Promise<number>;
  cached: (url: string, bytes?: number) => Promise<boolean>;
  readBlob: (url: string, size: number) => Promise<Blob>;
  cacheDelete: (repo: string) => Promise<void>;
  fetch: (url: string, init?: HfFetchInit) => Promise<Response>;
}

export interface HfFetchInit {
  signal?: AbortSignal | null;
}

export function createHfClient(transport: HfTransport): HfClient {
  const call = async <T>(
    command: string,
    args: Record<string, unknown>
  ): Promise<T> => {
    try {
      return await transport.invoke<T>(command, args);
    } catch (error) {
      throw toHfError(error);
    }
  };

  const cancel = (id: string): void => {
    transport.invoke("hf_cancel", { id }).catch(() => undefined);
  };

  /** Cancels `id` when `signal` aborts; returns the cleanup. */
  const cancelOnAbort = (id: string, signal?: AbortSignal | null) => {
    const onAbort = () => cancel(id);
    signal?.addEventListener("abort", onAbort, { once: true });
    return () => signal?.removeEventListener("abort", onAbort);
  };

  const download = async ({
    url,
    expected,
    onProgress,
    signal,
  }: HfDownloadOptions): Promise<number> => {
    if (signal?.aborted) {
      throw new HfError("hf:cancelled");
    }
    const id = newJobId();
    const progress = transport.channel<HfProgress>((message) => {
      // An abort before Rust knew the id: cancel again now that it does.
      if (signal?.aborted) {
        cancel(id);
        return;
      }
      onProgress?.(message);
    });
    const release = cancelOnAbort(id, signal);
    try {
      const size = await transport.invoke<number>("hf_download", {
        id,
        url,
        expected,
        onProgress: progress,
      });
      if (signal?.aborted) {
        throw new HfError("hf:cancelled");
      }
      return size;
    } catch (error) {
      throw toHfError(error);
    } finally {
      release();
    }
  };

  const cached = (url: string, bytes?: number): Promise<boolean> =>
    call<boolean>("hf_cached", { url, bytes: bytes ?? null });

  const readBlob = async (url: string, size: number): Promise<Blob> => {
    const parts: ArrayBuffer[] = [];
    let offset = 0;
    while (offset < size) {
      const length = Math.min(HF_READ_BYTES, size - offset);
      const piece = await call<ArrayBuffer>("hf_read", { url, offset, length });
      if (piece.byteLength === 0) {
        throw new HfError("hf:missing");
      }
      parts.push(piece);
      offset += piece.byteLength;
    }
    return new Blob(parts);
  };

  const cacheDelete = (repo: string): Promise<void> =>
    call<void>("hf_cache_delete", { repo });

  /** The body of stream `id`; `release` runs once it ends, fails or is cancelled. */
  const streamBody = (
    id: string,
    release: () => void
  ): ReadableStream<Uint8Array> =>
    new ReadableStream<Uint8Array>({
      pull: async (controller) => {
        let piece: Uint8Array;
        try {
          piece = new Uint8Array(
            await call<ArrayBuffer>("hf_stream_read", { id })
          );
        } catch (error) {
          release();
          throw error;
        }
        const data = piece.subarray(0, Math.max(0, piece.length - 1));
        if (data.length > 0) {
          controller.enqueue(data);
        }
        if (piece.length === 0 || piece.at(-1) === END_OF_BODY) {
          release();
          controller.close();
        }
      },
      cancel: () => {
        release();
        cancel(id);
      },
    });

  const hfFetch = async (
    url: string,
    init: HfFetchInit = {}
  ): Promise<Response> => {
    const { signal } = init;
    if (signal?.aborted) {
      throw new DOMException("The request was aborted", "AbortError");
    }
    const id = newJobId();
    const release = cancelOnAbort(id, signal);
    let head: HfStreamHead;
    try {
      head = await call<HfStreamHead>("hf_stream_open", { id, url });
    } finally {
      release();
    }
    const headers = new Headers();
    if (head.contentLength !== null) {
      headers.set("content-length", String(head.contentLength));
    }
    if (head.contentType) {
      headers.set("content-type", head.contentType);
    }
    const hasBody =
      head.status >= 200 &&
      head.status < 300 &&
      !NULL_BODY_STATUSES.has(head.status);
    if (!hasBody) {
      cancel(id);
      return new Response(null, { status: head.status, headers });
    }
    // An abort while the body is read stops the stream in Rust; the read
    // waiting on it then fails with `hf:cancelled`. The listener goes once
    // the body is over.
    const releaseBody = cancelOnAbort(id, signal);
    return new Response(streamBody(id, releaseBody), {
      status: head.status,
      headers,
    });
  };

  return { download, cached, readBlob, cacheDelete, fetch: hfFetch };
}

const client = createHfClient(tauriTransport);

export const hfDownload = client.download;
export const hfCached = client.cached;
export const hfReadBlob = client.readBlob;
export const hfCacheDelete = client.cacheDelete;
export const hfFetch = client.fetch;
