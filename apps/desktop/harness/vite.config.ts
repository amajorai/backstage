// Browser harness for the studio UI (video editor, recorder) without the Rust
// side. Dev only, never part of the app build. Run from apps/desktop:
//   bun x vite --config harness/vite.config.ts
// then open http://localhost:1430/harness/index.html
// HARNESS_PUBLIC points at a folder that holds `demo/project.json` and media.
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { harnessExportServer } from "./export-server";

const desktopRoot = path.resolve(__dirname, "..");
const scratch =
  process.env.HARNESS_SCRATCH ?? path.resolve(desktopRoot, ".harness");

export default defineConfig({
  root: desktopRoot,
  appType: "mpa",
  publicDir: process.env.HARNESS_PUBLIC ?? path.resolve(scratch, "public"),
  cacheDir: path.resolve(scratch, "cache"),
  plugins: [
    react(),
    harnessExportServer(),
    {
      // TEMPORARY: Security's keys.ts and provider-fetch.ts are not on this branch.
      name: "harness-ai-stubs",
      enforce: "pre",
      resolveId(source: string, importer?: string) {
        const inAi = importer?.includes("ai-providers") ?? false;
        if (source.endsWith("ai-providers/keys") || (inAi && source === "./keys")) {
          return path.resolve(__dirname, "ai-stubs/keys.ts");
        }
        if (source.endsWith("provider-fetch")) {
          return path.resolve(__dirname, "ai-stubs/provider-fetch.ts");
        }
        return null;
      },
    },
  ],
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
