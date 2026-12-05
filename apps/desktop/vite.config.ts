import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { litertWasm } from "./vite-litert-wasm";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), litertWasm(__dirname)],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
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
