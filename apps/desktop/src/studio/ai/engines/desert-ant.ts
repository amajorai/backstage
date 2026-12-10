// EVERYTHING that touches Desert Ant Labs' SDK lives in this one file:
// loading Uhm (filler words), running it, and telling whether it is loaded.
// Security reviews and hardens it here. (Transcription is Parakeet, in
// `parakeet.ts`; Desert Ant is used only for Uhm.)
//
// License rules (Desert Ant Labs Source-Available License 1.2):
// - Uhm is loaded ONLY through its published SDK package, unmodified. We
//   never load its weights with our own runtime code, never patch or
//   rebundle the SDK, and never copy its model files: the SDK downloads them
//   itself (from Desert Ant's repository on Hugging Face) and keeps them in
//   memory only.
// - The SDK's own license and telemetry requests (no audio, no text) are
//   never blocked, proxied or faked: they go straight from the page to Desert
//   Ant (the window's CSP lists their host).
//
// Hugging Face: the window's CSP has no Hugging Face host (only Rust talks to
// it, `src-tauri/src/hf`). Before the SDK loads, `installHfFetchRoute` makes
// the page's `fetch` send its GET requests for Hugging Face files through
// Rust, which streams each answer back unchanged and stores nothing. The SDK
// still asks for the same files from the same place and gets the same bytes.
// - Nothing the model returns (filler spans) goes to a log or to analytics;
//   it is returned to the caller and shown only in the editor.
//
// Host settings (SDK 5.0.0): its core reads `globalThis.__dalAppId` and
// `globalThis.__dalApiKey` when a model loads; there is no `configure()` call
// before SDK 6. Both are set in `applyHostSettings` below, before the first
// load. The app id is the Tauri bundle identifier. The key comes only from
// the build env `VITE_DESERT_ANT_KEY` (one key for the app; users are never
// asked for one) and is never logged or sent anywhere by our code. Without
// it the SDK runs in its development mode. `__dalDeviceId` is never set: the
// SDK keeps its own random install id.
//
// LiteRT.js (the SDK's model runtime) is loaded from the app's own files,
// never from a CDN: `vite-litert-wasm.ts` ships `@litertjs/core/wasm/` under
// `litert-wasm/` and `litertWasmDir` below points the SDK at it.
//
// Uhm runs on the page, not in a Web Worker. LiteRT.js loads its runtime
// with a script tag on a page and with `importScripts()` in a worker, and
// `importScripts()` does not exist in module workers, the only kind that can
// import this SDK (it uses top-level await). On a page every file comes from
// the app itself. The SDK is imported dynamically, so nothing of it loads
// until filler words are used; `desert-ant-client.ts` is the only caller.

import { installHfFetchRoute } from "@/lib/hf-fetch-route";
import type { FillerSpan } from "@/studio/ai/engines/types";
import { identifier as tauriIdentifier } from "../../../../src-tauri/tauri.conf.json";

type UhmModule = typeof import("@desert-ant-labs/uhm");
type UhmInstance = Awaited<ReturnType<UhmModule["Uhm"]["load"]>>;

/** Folder of the LiteRT.js runtime files (the same name as in `vite-litert-wasm.ts`). */
export const LITERT_WASM_FOLDER = "litert-wasm";

/** The app id the SDK reports with its License Check: the Tauri identifier. */
export const DESERT_ANT_APP_ID: string = tauriIdentifier;

/**
 * URL of the app's own copy of the LiteRT.js runtime, for `litertWasmDir`.
 * Always on the app's origin: `baseUrl` is the build's base path and `origin`
 * the page or worker location.
 */
export const litertWasmDir = (baseUrl: string, origin: string): string => {
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const resolved = new URL(`${base}${LITERT_WASM_FOLDER}/`, origin).href;
  // `tauri://localhost` has no `origin` a URL object reports: compare roots.
  if (!resolved.startsWith(new URL("/", origin).href)) {
    throw new Error("The filler word runtime must load from the app itself");
  }
  return resolved;
};

/** The build's Desert Ant key, or undefined (the SDK's development mode). */
export const desertAntKey = (value: unknown): string | undefined => {
  const key = typeof value === "string" ? value.trim() : "";
  return key ? key : undefined;
};

interface HostSettings {
  __dalAppId?: string;
  __dalApiKey?: string;
}

/**
 * Sets what the SDK's core reads from the global object. Not enumerable, so
 * a dump of the global object does not list the key.
 */
export const applyHostSettings = (
  target: object,
  key: string | undefined
): void => {
  const settings: HostSettings = { __dalAppId: DESERT_ANT_APP_ID };
  if (key) {
    settings.__dalApiKey = key;
  }
  for (const [name, value] of Object.entries(settings)) {
    Object.defineProperty(target, name, {
      value,
      enumerable: false,
      writable: false,
      configurable: true,
    });
  }
};

let uhm: Promise<UhmInstance> | null = null;
let uhmLoaded = false;

/** Loads Uhm once per session (downloads its 24 MB model from Hugging Face). */
export const loadUhm = (
  onProgress?: (fraction: number) => void
): Promise<UhmInstance> => {
  if (!uhm) {
    uhm = (async () => {
      applyHostSettings(
        globalThis,
        desertAntKey(import.meta.env.VITE_DESERT_ANT_KEY)
      );
      installHfFetchRoute(globalThis);
      const { Uhm } = await import("@desert-ant-labs/uhm");
      return await Uhm.load({
        onProgress,
        litertWasmDir: litertWasmDir(
          import.meta.env.BASE_URL ?? "/",
          globalThis.location.href
        ),
      });
    })();
    uhm.then(
      () => {
        uhmLoaded = true;
      },
      // A failed load may work later (offline now, online then).
      () => {
        uhm = null;
      }
    );
  }
  return uhm;
};

/** Releases the loaded model and its memory (the next use loads it again). */
export const disposeUhm = (): void => {
  const loaded = uhm;
  uhm = null;
  uhmLoaded = false;
  loaded?.then((model) => model.dispose()).catch(() => undefined);
};

/** Finds filler words in mono samples. Cuts happen on a click: precision bias. */
export const detectWithUhm = async (
  samples: Float32Array,
  sampleRate: number,
  onLoadProgress: (fraction: number) => void
): Promise<FillerSpan[]> => {
  const model = await loadUhm(onLoadProgress);
  const result = await model.detect(samples, sampleRate, { bias: "precision" });
  return result.fillers.map((filler) => ({
    start: filler.start,
    end: filler.end,
    ...(filler.type ? { label: filler.type } : {}),
  }));
};

const LICENSE_WORDS = /licen[cs]e/i;

/** True for an SDK error about its license (shown with a plain message). */
export const isLicenseFailure = (error: unknown): boolean =>
  LICENSE_WORDS.test(error instanceof Error ? error.message : String(error));

// ---------------------------------------------------------------------------
// Model state (Settings > Local AI)
// ---------------------------------------------------------------------------
//
// Checked in the harness with SDK 5.0.0: in the browser the SDK keeps Uhm's
// model file in memory only (nothing in the Cache API or IndexedDB), so it is
// downloaded again from Hugging Face the first time filler words are used
// after each app start. The SDK's own license record (localStorage keys under
// `ai.desertant.`) is never read, changed or deleted by our code.

/** True while Uhm is loaded in this session (no download needed). */
export const isUhmCached = (): Promise<boolean> => Promise.resolve(uhmLoaded);

/** Nothing is stored on disk for Uhm: unloading it (`disposeUhm`) is all. */
export const deleteUhmCache = (): Promise<void> => {
  disposeUhm();
  return Promise.resolve();
};
