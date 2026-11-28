import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installTauriMocks } from "./tauri-mocks";
import "../src/index.css";

// The mocks must exist before any app module loads: stores read settings at import.
installTauriMocks();

const params = new URLSearchParams(window.location.search);
const projectDir = params.get("project") ?? "/demo";

// `await window.__harness.runExport({ format: "mp4", height: 720, fps: 30 })`
// renders the project through studio/lib/export.ts into HARNESS_OUT.
window.__harness.runExport = async (settings) => {
  const [{ exportProject }, storage] = await Promise.all([
    import("../src/studio/lib/export"),
    import("../src/studio/lib/project-storage"),
  ]);
  const started = performance.now();
  try {
    const project = await storage.loadProject(projectDir);
    const cursorTrack = await storage.loadCursorTrack(projectDir, project);
    const plan = await exportProject({
      project,
      projectDir,
      cursorTrack,
      settings: {
        outputPath: "harness-export.mp4",
        format: "mp4",
        height: 720,
        fps: 30,
        quality: "standard",
        ...settings,
      } as Parameters<typeof exportProject>[0]["settings"],
      onProgress: (progress) => {
        window.__harness.exportProgress = progress;
      },
    });
    const result = {
      ok: true,
      plan,
      ms: Math.round(performance.now() - started),
    };
    window.__harness.exportResult = result;
    return result;
  } catch (error) {
    const result = {
      ok: false,
      error: String(error),
      ms: Math.round(performance.now() - started),
    };
    window.__harness.exportResult = result;
    return result;
  }
};

const start = async (): Promise<void> => {
  const { VideoEditor } = await import("../src/studio/components/VideoEditor");
  const rootElement = document.getElementById("root");
  if (!rootElement) {
    throw new Error("Root element not found");
  }
  createRoot(rootElement).render(
    <StrictMode>
      <div className="flex h-screen w-screen flex-col bg-background text-foreground">
        <VideoEditor
          isActive
          onClose={() =>
            window.__harness.calls.push({
              cmd: "harness:close",
              at: Date.now(),
            })
          }
          onExport={() =>
            window.__harness.calls.push({
              cmd: "harness:export",
              at: Date.now(),
            })
          }
          projectDir={projectDir}
        />
      </div>
    </StrictMode>
  );
};

start();
