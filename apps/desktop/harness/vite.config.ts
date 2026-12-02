// Browser harness for the studio UI (video editor, recorder) without the Rust
// side. Dev only, never part of the app build. Run from apps/desktop:
//   bun x vite --config harness/vite.config.ts
// then open http://localhost:1430/harness/index.html (the video editor alone)
// or http://localhost:1430/harness/app.html (the whole app, see app-main.tsx).
// HARNESS_PUBLIC points at a folder that holds `demo/project.json` and media.
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { harnessExportServer } from "./export-server";
import { harnessFsServer } from "./fs-server";

const desktopRoot = path.resolve(__dirname, "..");
const scratch =
  process.env.HARNESS_SCRATCH ?? path.resolve(desktopRoot, ".harness");
const publicDir = process.env.HARNESS_PUBLIC ?? path.resolve(scratch, "public");

export default defineConfig({
  root: desktopRoot,
  appType: "mpa",
  publicDir,
  cacheDir: path.resolve(scratch, "cache"),
  plugins: [react(), harnessExportServer(), harnessFsServer(publicDir)],
  resolve: {
    alias: { "@": path.resolve(desktopRoot, "./src") },
  },
  worker: { format: "es" },
  clearScreen: false,
  server: {
    port: 1430,
    strictPort: true,
    fs: { strict: false },
    watch: { ignored: ["**/src-tauri/**"] },
  },
});
