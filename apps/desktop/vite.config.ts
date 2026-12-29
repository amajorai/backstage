import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { litertWasm } from "./vite-litert-wasm";

const host = process.env.TAURI_DEV_HOST;

const UNUSED_RUNTIME = /ort-wasm-simd-threaded\.asyncify-[^/]*\.wasm$/;

/**
 * Leaves out a 27 MB file the app never opens: ONNX Runtime's `asyncify`
 * WebAssembly. Only the background removal package imports the script that
 * names it, and that package always loads its own copy of the runtime
 * (`env.wasm.wasmPaths`).
 */
const withoutUnusedRuntime = (): Plugin => ({
  name: "backstage-without-unused-runtime",
  enforce: "post",
  generateBundle: {
    order: "post",
    handler(_options, bundle) {
      for (const name of Object.keys(bundle)) {
        if (UNUSED_RUNTIME.test(name)) {
          Reflect.deleteProperty(bundle, name);
        }
      }
    },
  },
});

export default defineConfig({
  plugins: [react(), litertWasm(__dirname), withoutUnusedRuntime()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // Its build that loads its own .wasm file; the default one needs a
      // bundler plugin for WebAssembly modules.
      "loro-crdt": "loro-crdt/browser",
    },
  },
  worker: {
    format: "es",
  },
  // Local AI: the Desert Ant SDK uses top-level await, and it and ONNX
  // Runtime find their .wasm files next to their own scripts. Not
  // pre-bundled (that moves the scripts, and would give parakeet.js its own
  // copy of ONNX Runtime), and built for targets with top-level await
  // (every webview Tauri 2 supports has it).
  optimizeDeps: {
    exclude: [
      "@desert-ant-labs/core",
      "@desert-ant-labs/uhm",
      "loro-crdt",
      "onnxruntime-web",
      "parakeet.js",
    ],
    esbuildOptions: { target: "esnext" },
  },
  build: {
    target: "esnext",
    rollupOptions: {
      // The capture toolbar and overlay windows load their own small page.
      input: {
        main: path.resolve(__dirname, "index.html"),
        capture: path.resolve(__dirname, "capture.html"),
      },
    },
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
