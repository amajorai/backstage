// Browser harness for the studio UI (video editor, recorder) without the Rust
// side. Dev only, never part of the app build. Run from apps/desktop:
//   bun x vite --config harness/vite.config.ts
// then open http://localhost:1430/harness/index.html (the video editor alone)
// or http://localhost:1430/harness/app.html (the whole app, see app-main.tsx).
// HARNESS_PUBLIC points at a folder that holds `demo/project.json` and media.
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { litertWasm } from "../vite-litert-wasm";
import { harnessExportServer } from "./export-server";
import { harnessFsServer } from "./fs-server";
import { harnessReportServer } from "./report-server";

const desktopRoot = path.resolve(__dirname, "..");
const scratch =
  process.env.HARNESS_SCRATCH ?? path.resolve(desktopRoot, ".harness");
const publicDir = process.env.HARNESS_PUBLIC ?? path.resolve(scratch, "public");

export default defineConfig({
  root: desktopRoot,
  appType: "mpa",
  publicDir,
  cacheDir: path.resolve(scratch, "cache"),
  plugins: [
    react(),
    harnessExportServer(),
    harnessFsServer(publicDir),
    harnessReportServer(),
    litertWasm(desktopRoot),
  ],
  resolve: {
    alias: {
      "@": path.resolve(desktopRoot, "./src"),
      // As in the app's own config.
      "loro-crdt": "loro-crdt/browser",
    },
  },
  worker: { format: "es" },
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
  build: { target: "esnext" },
  clearScreen: false,
  server: {
    port: 1430,
    strictPort: true,
    fs: { strict: false },
    watch: { ignored: ["**/src-tauri/**"] },
  },
});
