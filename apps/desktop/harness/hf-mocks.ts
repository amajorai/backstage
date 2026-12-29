// The Rust Hugging Face commands (`src-tauri/src/hf`) for the browser harness.
// Files are fetched with the browser's own `fetch` (Hugging Face allows CORS)
// and kept in memory for the tab, so harness model loads work as in the app.
// Sizes and hashes are not checked here; Rust does that in the app. The
// telemetry commands (`src-tauri/src/telemetry`) are answered too: the
// harness build has no analytics or logging, so they accept and send nothing.

import { sendReport } from "./report-mocks";

interface ProgressChannel {
  onmessage: (message: { received: number; total: number | null }) => void;
}

/** An `hf:` code, rejected as a plain string like a Tauri command error. */
class HfCode extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

type Reader = ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>>;

const files = new Map<string, Blob>();
const jobs = new Map<string, AbortController>();
const streams = new Map<string, Reader>();

/** The token's shape in `hf/token.rs`; the token itself is not kept. */
const TOKEN = /^[A-Za-z0-9_-]{1,256}$/;
let tokenSaved = false;

const saveToken = (token: unknown): void => {
  if (!(typeof token === "string" && TOKEN.test(token.trim()))) {
    throw new HfCode("hf:invalid_token");
  }
  tokenSaved = true;
};

// Captured when the mocks are installed, before the app wraps `fetch` for
// Hugging Face URLs (`desert-ant.ts`): the mock must not call itself.
let nativeFetch: typeof fetch = globalThis.fetch.bind(globalThis);

const statusCode = (status: number): string =>
  status === 401 || status === 403 ? "hf:unauthorized" : `hf:http:${status}`;

const startJob = (id: string): AbortController => {
  if (jobs.has(id)) {
    throw new HfCode("hf:busy");
  }
  const controller = new AbortController();
  jobs.set(id, controller);
  return controller;
};

const failure = (signal: AbortSignal): HfCode =>
  new HfCode(signal.aborted ? "hf:cancelled" : "hf:network");

const fetchFile = async (
  url: string,
  signal: AbortSignal
): Promise<Response> => {
  try {
    return await nativeFetch(url, { signal });
  } catch {
    throw failure(signal);
  }
};

const readAll = async (
  response: Response,
  signal: AbortSignal,
  channel?: ProgressChannel
): Promise<Blob> => {
  if (!(response.ok && response.body)) {
    throw new HfCode(statusCode(response.status));
  }
  const header = response.headers.get("content-length");
  const total = header ? Number(header) : null;
  const reader = response.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let received = 0;
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array<ArrayBuffer>>;
    try {
      chunk = await reader.read();
    } catch {
      throw failure(signal);
    }
    if (chunk.done) {
      return new Blob(parts);
    }
    parts.push(chunk.value);
    received += chunk.value.length;
    channel?.onmessage({ received, total });
  }
};

const download = async (record: Record<string, unknown>): Promise<number> => {
  const id = String(record.id);
  const url = String(record.url);
  // As in Rust, every download names its size and SHA-256.
  if (!record.expected) {
    throw new HfCode("hf:bad_request");
  }
  const controller = startJob(id);
  try {
    const response = await fetchFile(url, controller.signal);
    const file = await readAll(
      response,
      controller.signal,
      record.onProgress as ProgressChannel | undefined
    );
    files.set(url, file);
    return file.size;
  } finally {
    jobs.delete(id);
  }
};

const read = async (record: Record<string, unknown>): Promise<ArrayBuffer> => {
  const file = files.get(String(record.url));
  if (!file) {
    throw new HfCode("hf:missing");
  }
  const offset = Number(record.offset);
  return await file.slice(offset, offset + Number(record.length)).arrayBuffer();
};

const deleteRepo = (repo: string): void => {
  for (const url of [...files.keys()]) {
    if (url.includes(`/${repo}/`)) {
      files.delete(url);
    }
  }
};

const streamOpen = async (record: Record<string, unknown>) => {
  const id = String(record.id);
  const controller = startJob(id);
  try {
    const response = await fetchFile(String(record.url), controller.signal);
    if (response.ok && response.body) {
      streams.set(id, response.body.getReader());
    } else {
      jobs.delete(id);
    }
    const length = response.headers.get("content-length");
    return {
      status: response.status,
      contentLength: length ? Number(length) : null,
      contentType: response.headers.get("content-type"),
    };
  } catch (error) {
    jobs.delete(id);
    throw error;
  }
};

/** One piece with the end marker of `hf/stream.rs` (0 more, 1 end). */
const streamRead = async (id: string): Promise<ArrayBuffer> => {
  const reader = streams.get(id);
  if (!reader) {
    throw new HfCode("hf:gone");
  }
  let chunk: ReadableStreamReadResult<Uint8Array<ArrayBuffer>>;
  try {
    chunk = await reader.read();
  } catch {
    throw new HfCode("hf:cancelled");
  }
  const data = chunk.value ?? new Uint8Array();
  const piece = new Uint8Array(data.length + 1);
  piece.set(data);
  piece[data.length] = chunk.done ? 1 : 0;
  if (chunk.done) {
    streams.delete(id);
    jobs.delete(id);
  }
  return piece.buffer;
};

const cancel = (id: string): void => {
  jobs.get(id)?.abort();
  jobs.delete(id);
  streams
    .get(id)
    ?.cancel()
    .catch(() => undefined);
  streams.delete(id);
};

const answer = async (
  cmd: string,
  record: Record<string, unknown>
): Promise<{ value: unknown } | undefined> => {
  switch (cmd) {
    case "hf_download":
      return { value: await download(record) };
    case "hf_cancel":
      cancel(String(record.id));
      return { value: null };
    case "hf_cached":
      return { value: files.has(String(record.url)) };
    case "hf_read":
      return { value: await read(record) };
    case "hf_cache_delete":
      deleteRepo(String(record.repo));
      return { value: null };
    case "hf_stream_open":
      return { value: await streamOpen(record) };
    case "hf_stream_read":
      return { value: await streamRead(String(record.id)) };
    case "hf_token_status":
      return { value: tokenSaved };
    case "hf_token_save":
      saveToken(record.token);
      return { value: null };
    case "hf_token_remove":
      tokenSaved = false;
      return { value: null };
    case "telemetry_status":
      return { value: { analytics: false, logging: false } };
    case "problem_report_send":
      return { value: await sendReport(record.report) };
    case "telemetry_set_enabled":
    case "analytics_capture":
    case "log_ingest":
      return { value: null };
    default:
      return;
  }
};

/** Answers an `hf_*` or telemetry command, or `undefined` for any other. */
export const hfCommand = (
  cmd: string,
  record: Record<string, unknown>
): Promise<{ value: unknown } | undefined> =>
  answer(cmd, record).catch((error: unknown) =>
    Promise.reject(error instanceof HfCode ? error.code : error)
  );

export const installHfMocks = (): void => {
  nativeFetch = globalThis.fetch.bind(globalThis);
};
