// The desktop app as a web page: the same React app, with the Rust side
// played in the browser (see runtime/). The landing page shows it as the
// "try it" demo. Run from apps/desktop:
//   bun run demo:dev     http://localhost:1440
//   bun run demo:build   writes apps/web/public/demo (served at /demo)
import { readFileSync } from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { demoSeedWriter } from "./seed-writer";

// The on-device AI engines (transcripts, filler words, voice detection) ship
// about 130 MB of WebAssembly. The demo never runs them, so in its build they
// are a small module that says so, and the page stays small.
const DESKTOP_ONLY_MODULES =
  /^(onnxruntime-web|parakeet\.js|@desert-ant-labs\/(core|uhm))(\/|$)/;
const DESKTOP_ONLY_ID = "\0demo-desktop-only";
const DESKTOP_ONLY_MESSAGE =
  "Transcripts, silences and filler words run on your computer, so they need the desktop app, which is a free download. This is the browser demo.";
// The model workers download their models before they reach the engines
// above (the speech model is up to 1.2 GB), so in the demo they answer at
// once instead. Every method the clients call is listed, `status` too: an
// unlisted one answers "Unknown method ..." on screen.
const MODEL_WORKERS = /\/studio\/ai\/engines\/(parakeet|silero)\.worker\.ts$/;
const desktopOnlyModules = (): Plugin => ({
  name: "demo-desktop-only-modules",
  enforce: "pre",
  resolveId(id) {
    return DESKTOP_ONLY_MODULES.test(id) ? DESKTOP_ONLY_ID : null;
  },
  transform(_code, id) {
    if (!MODEL_WORKERS.test(id.split("?")[0].replaceAll("\\", "/"))) {
      return null;
    }
    return `
import { serveRpc, workerScope } from "@/studio/ai/worker-rpc";
const fail = () => Promise.reject(new Error(${JSON.stringify(DESKTOP_ONLY_MESSAGE)}));
serveRpc(workerScope(), {
  status: fail,
  overrideBackend: () => Promise.resolve(null),
  load: fail,
  transcribe: fail,
  analyse: fail,
});
`;
  },
  load(id) {
    if (id !== DESKTOP_ONLY_ID) {
      return null;
    }
    return `
const message = ${JSON.stringify(DESKTOP_ONLY_MESSAGE)};
const fail = () => { throw new Error(message); };
export const env = { wasm: {} };
export class InferenceSession { static create() { return Promise.reject(new Error(message)); } }
export class Tensor { constructor() { fail(); } }
export class Uhm { static load() { return Promise.reject(new Error(message)); } }
export const fromUrls = () => Promise.reject(new Error(message));
export default "";
`;
  },
});

const demoRoot = import.meta.dirname;

/** The two modules main.tsx imports once the example work is in place. */
const LATE_MODULES = [/\/src\/App\.tsx$/, /\/demo\/demo-chrome\.tsx$/];
const RECORDING_PROJECT = /^\/appdata\/recordings\/[^/]+\/project\.json$/;

/** The recordings' project files, which seed.ts reads before the app starts. */
const seedProjects = (): string[] => {
  const manifest = JSON.parse(
    readFileSync(path.resolve(demoRoot, "public/seed/manifest.json"), "utf8")
  ) as { files: [string, number][] };
  return manifest.files
    .map(([file]) => file)
    .filter((file) => RECORDING_PROJECT.test(file));
};

/**
 * main.tsx asks for the app only once the example work is in place. These
 * tags let the browser fetch the app's files in the meantime; nothing in them
 * runs any earlier.
 */
const fetchAppEarly = (): Plugin => ({
  name: "demo-fetch-app-early",
  transformIndexHtml: {
    order: "post",
    handler(html, { bundle }) {
      const chunks = Object.values(bundle ?? {}).filter(
        (file) => file.type === "chunk"
      );
      const late = chunks.filter((chunk) =>
        chunk.moduleIds.some((id) =>
          LATE_MODULES.some((module) => module.test(id.replaceAll("\\", "/")))
        )
      );
      const scripts = new Set(
        late.flatMap((chunk) => [chunk.fileName, ...chunk.imports])
      );
      const styles = new Set(
        chunks
          .filter((chunk) => scripts.has(chunk.fileName))
          .flatMap((chunk) => [...(chunk.viteMetadata?.importedCss ?? [])])
      );
      const preload = (href: string, attrs: Record<string, string>) => ({
        tag: "link",
        attrs: { ...attrs, crossorigin: true, href },
        injectTo: "head" as const,
      });
      // The page's own script and style sheet are in it already.
      const isNew = (file: string) => !html.includes(`"/demo/${file}"`);
      return [
        ...[...scripts]
          .filter(isNew)
          .map((file) => preload(`/demo/${file}`, { rel: "modulepreload" })),
        ...[...styles]
          .filter(isNew)
          .map((file) =>
            preload(`/demo/${file}`, { rel: "preload", as: "style" })
          ),
        ...seedProjects().map((file) =>
          preload(`/demo/seed${file}`, {
            rel: "preload",
            as: "fetch",
            type: "application/json",
          })
        ),
      ];
    },
  },
});

const desktopRoot = path.resolve(demoRoot, "..");
const { version } = JSON.parse(
  readFileSync(path.resolve(desktopRoot, "package.json"), "utf8")
) as { version: string };

export default defineConfig(({ command }) => ({
  root: demoRoot,
  // No fallback page: a missing file is a 404, not index.html.
  appType: "mpa",
  base: command === "build" ? "/demo/" : "/",
  publicDir: path.resolve(demoRoot, "public"),
  cacheDir: path.resolve(desktopRoot, "node_modules/.vite-demo"),
  plugins: [
    ...(command === "build" ? [desktopOnlyModules(), fetchAppEarly()] : []),
    react(),
    demoSeedWriter(path.resolve(demoRoot, "public/seed")),
  ],
  resolve: {
    alias: { "@": path.resolve(desktopRoot, "./src") },
  },
  define: {
    __DEMO_APP_VERSION__: JSON.stringify(version),
  },
  worker: {
    format: "es",
    plugins: () => (command === "build" ? [desktopOnlyModules()] : []),
  },
  optimizeDeps: {
    exclude: [
      "@desert-ant-labs/core",
      "@desert-ant-labs/uhm",
      "onnxruntime-web",
      "parakeet.js",
    ],
    esbuildOptions: { target: "esnext" },
  },
  build: {
    target: "esnext",
    outDir: path.resolve(desktopRoot, "../web/public/demo"),
    emptyOutDir: true,
  },
  clearScreen: false,
  server: {
    port: 1440,
    strictPort: true,
    fs: { strict: false },
    // Saving a new seed from the running demo must not reload it half way.
    watch: { ignored: ["**/src-tauri/**", "**/demo/public/seed/**"] },
  },
}));
