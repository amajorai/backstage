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

const APP_MODULE = /\/src\/App\.tsx$/;
/**
 * main.tsx asks for the app only once the example work is in place. These
 * tags let the browser fetch the app's files in the meantime; nothing in them
 * runs any earlier.
 */
const fetchAppEarly = (): Plugin => ({
  name: "demo-fetch-app-early",
  transformIndexHtml: {
    order: "post",
    handler(_html, { bundle }) {
      const chunks = Object.values(bundle ?? {}).filter(
        (file) => file.type === "chunk"
      );
      const app = chunks.find((chunk) =>
        chunk.moduleIds.some((id) => APP_MODULE.test(id.replaceAll("\\", "/")))
      );
      const files = app ? [app.fileName, ...app.imports] : [];
      return files.map((file) => ({
        tag: "link",
        attrs: {
          rel: "modulepreload",
          crossorigin: true,
          href: `/demo/${file}`,
        },
        injectTo: "head" as const,
      }));
    },
  },
});

const demoRoot = import.meta.dirname;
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
