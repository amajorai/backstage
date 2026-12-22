// Ships LiteRT.js's WebAssembly runtime (`@litertjs/core/wasm/`) with the app,
// so the Desert Ant SDK (Uhm, filler words) never loads code from a CDN.
// Without this the SDK takes the runtime from
// https://cdn.jsdelivr.net/npm/@litertjs/core/wasm/ (no version in the URL).
//
// Dev server: the files are served from node_modules under `/litert-wasm/`.
// Build: the same files are written to `dist/litert-wasm/`.
// `src/studio/ai/engines/desert-ant.ts` passes that folder to `Uhm.load()`.
//
// The version is pinned: a different installed version stops the build, so a
// dependency bump cannot ship an unreviewed runtime.

import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

/** Folder name under the app's base URL (also in `desert-ant.ts`). */
export const LITERT_WASM_FOLDER = "litert-wasm";
/** The reviewed `@litertjs/core` version. */
export const LITERT_VERSION = "2.6.0";

/**
 * The two runtimes the SDK can load: the normal one, and the one for webviews
 * without relaxed SIMD. The package's `threaded` and `jspi` runtimes load only
 * with options the SDK never passes, so they stay out of the installer.
 */
export const LITERT_WASM_FILES = [
  "litert_wasm_compat_internal.js",
  "litert_wasm_compat_internal.wasm",
  "litert_wasm_internal.js",
  "litert_wasm_internal.wasm",
] as const;

const contentType = (name: string): string =>
  name.endsWith(".wasm") ? "application/wasm" : "text/javascript";

/** The package's `wasm/` folder, checked for version and files. */
const wasmFolder = (desktopRoot: string): string => {
  const packageDir = path.resolve(desktopRoot, "node_modules/@litertjs/core");
  const manifest = JSON.parse(
    fs.readFileSync(path.join(packageDir, "package.json"), "utf8")
  ) as { version?: string };
  if (manifest.version !== LITERT_VERSION) {
    throw new Error(
      `@litertjs/core is ${manifest.version}, but ${LITERT_VERSION} is the reviewed version (see vite-litert-wasm.ts)`
    );
  }
  const folder = path.join(packageDir, "wasm");
  for (const name of LITERT_WASM_FILES) {
    if (!fs.existsSync(path.join(folder, name))) {
      throw new Error(`@litertjs/core/wasm/${name} is missing`);
    }
  }
  return folder;
};

/** @param desktopRoot the `apps/desktop` folder (where node_modules is). */
export const litertWasm = (desktopRoot: string): Plugin => {
  let folder = "";
  let base = "/";
  return {
    name: "backstage-litert-wasm",
    configResolved(config) {
      folder = wasmFolder(desktopRoot);
      base = config.base;
    },
    configureServer(server) {
      const prefix = `${base}${LITERT_WASM_FOLDER}/`;
      server.middlewares.use((request, response, next) => {
        const url = (request.url ?? "").split("?")[0];
        if (!url.startsWith(prefix)) {
          next();
          return;
        }
        const name = url.slice(prefix.length);
        const known = LITERT_WASM_FILES.find((file) => file === name);
        if (!known) {
          response.statusCode = 404;
          response.end();
          return;
        }
        const file = path.join(folder, known);
        response.setHeader("Content-Type", contentType(known));
        response.setHeader("Content-Length", fs.statSync(file).size);
        response.setHeader("Cache-Control", "no-cache");
        fs.createReadStream(file).pipe(response);
      });
    },
    generateBundle() {
      for (const name of LITERT_WASM_FILES) {
        this.emitFile({
          type: "asset",
          fileName: `${LITERT_WASM_FOLDER}/${name}`,
          source: fs.readFileSync(path.join(folder, name)),
        });
      }
    },
  };
};
