// Stands in for the Tauri runtime in a plain browser tab, so studio UI can be
// opened and checked without the Rust side. Files are read over HTTP from the
// harness public folder; writes stay in memory and are listed on
// `window.__harness.writes` for checks.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import {
  type CollabHarness,
  collabCommand,
  installCollabMocks,
} from "./collab-mocks";
import { hfCommand, installHfMocks } from "./hf-mocks";

interface InvokeOptions {
  headers?: Record<string, string>;
}

interface HarnessState {
  files: Map<string, string>;
  writes: { path: string; at: number; bytes: number }[];
  calls: { cmd: string; at: number }[];
  exports: { call: string; status: number; result: Record<string, unknown> }[];
  exportProgress?: unknown;
  exportResult?: unknown;
  runExport?: (settings: Record<string, unknown>) => Promise<unknown>;
  /** Local AI steps on the open project (`main.tsx`), for real-model checks. */
  localAi?: Record<string, (...args: never[]) => Promise<unknown>>;
  /** Plays the network, the seat and the license of a session. */
  collab?: CollabHarness;
}

declare global {
  interface Window {
    __harness: HarnessState;
  }
}

const state: HarnessState = {
  files: new Map(),
  writes: [],
  calls: [],
  exports: [],
};

const normalize = (value: string): string =>
  value.replaceAll("\\", "/").replace(/\/{2,}/g, "/");

const existsOverHttp = async (filePath: string): Promise<boolean> => {
  const response = await fetch(filePath, { method: "HEAD" });
  const type = response.headers.get("content-type") ?? "";
  return response.ok && !type.includes("text/html");
};

const readText = async (filePath: string): Promise<string> => {
  const cached = state.files.get(filePath);
  if (cached !== undefined) {
    return cached;
  }
  const response = await fetch(filePath);
  if (!response.ok) {
    throw new Error(`No such file: ${filePath}`);
  }
  return await response.text();
};

const storeCommand = (name: string): unknown => {
  if (name === "load" || name === "get_store") {
    return 1;
  }
  if (name === "get") {
    return [null, false];
  }
  if (name === "has" || name === "delete") {
    return false;
  }
  if (name === "keys" || name === "values" || name === "entries") {
    return [];
  }
  if (name === "length") {
    return 0;
  }
  return null;
};

const exportCall = async (
  call: string,
  body: BodyInit | null
): Promise<Record<string, unknown>> => {
  const response = await fetch(`/__harness/export/${call}`, {
    method: "POST",
    body,
  });
  const result = (await response.json()) as Record<string, unknown>;
  if (!call.startsWith("write")) {
    state.exports.push({ call, status: response.status, result });
  }
  if (!response.ok) {
    throw new Error(String(result.stderr ?? result.error ?? "Export failed"));
  }
  return result;
};

// The Rust export pipe, played by the harness dev server and a real ffmpeg.
const exportCommand = async (
  cmd: string,
  args: unknown,
  options?: InvokeOptions
): Promise<unknown> => {
  if (cmd === "studio_export_start") {
    const record = args as { options: unknown };
    const result = await exportCall("start", JSON.stringify(record.options));
    return result.jobId;
  }
  if (cmd === "studio_export_write") {
    const jobId = options?.headers?.["x-job-id"] ?? "";
    await exportCall(`write?job=${jobId}`, args as Uint8Array<ArrayBuffer>);
    return null;
  }
  const jobId = String((args as { jobId: string }).jobId);
  const call = cmd === "studio_export_finish" ? "finish" : "cancel";
  await exportCall(`${call}?job=${jobId}`, null);
  return null;
};

// `studio_audio_peaks`, played by the browser's own decoder: the loudest
// sample of each bucket, 0 to 1, like the Rust command returns.
const audioPeaks = async (path: string, buckets: number): Promise<number[]> => {
  const response = await fetch(normalize(path));
  if (!response.ok) {
    throw new Error(`No such file: ${path}`);
  }
  const context = new OfflineAudioContext(1, 1, 48_000);
  const audio = await context.decodeAudioData(await response.arrayBuffer());
  const samples = audio.getChannelData(0);
  const size = Math.max(1, Math.floor(samples.length / buckets));
  const peaks: number[] = [];
  for (let bucket = 0; bucket < buckets; bucket++) {
    let peak = 0;
    const end = Math.min(samples.length, (bucket + 1) * size);
    for (let index = bucket * size; index < end; index++) {
      peak = Math.max(peak, Math.abs(samples[index] ?? 0));
    }
    peaks.push(Math.min(1, peak));
  }
  return peaks;
};

type ExtraHandler = (
  cmd: string,
  record: Record<string, unknown>
) => Promise<{ value: unknown } | undefined>;

// The whole-app page (app.html) answers more commands; see app-mocks.ts.
let extraHandler: ExtraHandler | undefined;

const handle = async (
  cmd: string,
  args: unknown,
  options?: InvokeOptions
): Promise<unknown> => {
  state.calls.push({ cmd, at: Date.now() });
  const record = (args ?? {}) as Record<string, unknown>;
  const extra =
    (await collabCommand(cmd, args, options?.headers)) ??
    (await hfCommand(cmd, record)) ??
    (await extraHandler?.(cmd, record));
  if (extra) {
    return extra.value;
  }
  switch (cmd) {
    case "plugin:path|join":
      return normalize((record.paths as string[]).join("/"));
    case "plugin:path|is_absolute":
      return String(record.path).startsWith("/");
    case "plugin:fs|exists": {
      const filePath = normalize(String(record.path));
      return state.files.has(filePath) || (await existsOverHttp(filePath));
    }
    case "plugin:fs|read_text_file": {
      const text = await readText(normalize(String(record.path)));
      return new TextEncoder().encode(text).buffer;
    }
    case "plugin:fs|write_text_file": {
      const filePath = normalize(
        decodeURIComponent(options?.headers?.path ?? "")
      );
      const text = new TextDecoder().decode(args as Uint8Array);
      state.files.set(filePath, text);
      state.writes.push({ path: filePath, at: Date.now(), bytes: text.length });
      return null;
    }
    case "plugin:fs|rename": {
      const from = normalize(String(record.oldPath));
      const to = normalize(String(record.newPath));
      const text = state.files.get(from);
      if (text === undefined) {
        throw new Error(`No such file: ${from}`);
      }
      state.files.delete(from);
      state.files.set(to, text);
      state.writes.push({ path: to, at: Date.now(), bytes: text.length });
      return null;
    }
    case "plugin:dialog|open":
    case "plugin:dialog|save":
      return null;
    default:
      break;
  }
  if (cmd.startsWith("plugin:store|")) {
    return storeCommand(cmd.slice("plugin:store|".length));
  }
  if (
    cmd === "studio_audio_peaks" &&
    !window.location.search.includes("nopeaks")
  ) {
    const peakArgs = record.args as { path: string; buckets: number };
    return await audioPeaks(peakArgs.path, peakArgs.buckets);
  }
  if (cmd.startsWith("studio_export_")) {
    return await exportCommand(cmd, args, options);
  }
  if (cmd.startsWith("studio_")) {
    throw new Error(`${cmd} is not available in the browser harness`);
  }
  return null;
};

export const installTauriMocks = (extra?: ExtraHandler): void => {
  extraHandler = extra;
  installHfMocks();
  mockWindows("main");
  mockIPC(() => null, { shouldMockEvents: true });
  const internals = (
    window as unknown as { __TAURI_INTERNALS__: Record<string, unknown> }
  ).__TAURI_INTERNALS__;
  const eventInvoke = internals.invoke as (
    cmd: string,
    args: unknown,
    options?: InvokeOptions
  ) => Promise<unknown>;
  internals.invoke = (cmd: string, args: unknown, options?: InvokeOptions) =>
    cmd.startsWith("plugin:event|")
      ? eventInvoke(cmd, args, options)
      : handle(cmd, args, options);
  // Media elements load straight from the harness server.
  internals.convertFileSrc = (filePath: string) => normalize(filePath);
  (window as unknown as Record<string, unknown>).__TAURI_OS_PLUGIN_INTERNALS__ =
    {
      platform: "windows",
      os_type: "windows",
      family: "windows",
      arch: "x86_64",
      eol: "\r\n",
      version: "10.0.26200",
      exe_extension: "exe",
    };
  window.__harness = state;
  state.collab = installCollabMocks();
};
