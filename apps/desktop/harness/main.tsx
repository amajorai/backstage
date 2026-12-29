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
      watermark: false,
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

// Local AI on the open project, with the real engines (Silero, Parakeet, Uhm):
//   await window.__harness.localAi.findSilences()
//   await window.__harness.localAi.transcribe()
// Each step reports its wall time. Results stay in the page.
const localAiModules = () =>
  Promise.all([
    import("../src/studio/lib/open-editors"),
    import("../src/studio/ai/actions"),
    import("../src/studio/ai/ai-editor-store"),
    import("../src/studio/ai/engines/live"),
    import("../src/studio/ai/engines/desert-ant-client"),
    import("../src/studio/ai/engines/parakeet-client"),
  ]);

const openDemo = async () => {
  const [editors, actions, aiStores, live, desertAnt, parakeet] =
    await localAiModules();
  const id = new URLSearchParams(window.location.search).get("id");
  const editor = editors.openEditorFor(id ?? "localai-demo");
  if (!editor) {
    throw new Error(
      "The demo project is not open yet (or pass ?id=<project id>)"
    );
  }
  return {
    editor,
    ai: aiStores.aiStoreFor(editor),
    actions,
    context: live.liveAiContext,
    desertAnt,
    parakeet,
  };
};

const timed = async <T,>(work: () => Promise<T>) => {
  const started = performance.now();
  const value = await work();
  return { ms: Math.round(performance.now() - started), value };
};

window.__harness.localAi = {
  findSilences: async () => {
    const { editor, ai, actions, context } = await openDemo();
    const result = await timed(() => actions.findSilences(editor, ai, context));
    return { ...result, silences: ai.getState().silences };
  },
  cutSilences: async () => {
    const { editor, ai, actions } = await openDemo();
    return await Promise.resolve(actions.cutSilences(editor, ai));
  },
  loadParakeet: async () => {
    const { parakeet } = await openDemo();
    return await timed(() => parakeet.downloadParakeet());
  },
  transcribe: async () => {
    const { editor, ai, actions, context } = await openDemo();
    const result = await timed(() => actions.transcribe(editor, ai, context));
    return {
      ms: result.ms,
      wordCount: result.value.wordCount,
      model: result.value.transcript.model,
      realtimeFactor: result.value.realtimeFactor,
      text: result.value.transcript.words.map((word) => word.text).join(" "),
    };
  },
  /** `"wasm"` or `"webgpu"` for the next Parakeet load, null for automatic. */
  parakeetBackend: async (backend: "webgpu" | "wasm" | null) => {
    const { parakeet } = await openDemo();
    parakeet.forceParakeetBackend(backend);
    return backend;
  },
  loadUhm: async () => {
    const { desertAnt } = await openDemo();
    return await timed(() => desertAnt.downloadUhm());
  },
  findFillers: async () => {
    const { editor, ai, actions, context } = await openDemo();
    const result = await timed(() => actions.findFillers(editor, ai, context));
    return { ...result, fillers: ai.getState().fillers };
  },
  captionsOn: async () => {
    const { editor, actions } = await openDemo();
    actions.updateCaptions(editor, { enabled: true }, "Captions on");
    await editor.getState().save();
    return await Promise.resolve(editor.getState().edit.captions);
  },
  subtitles: async () => {
    const { editor, actions } = await openDemo();
    return await Promise.resolve({
      srt: actions.subtitleFile(editor, "srt"),
      vtt: actions.subtitleFile(editor, "vtt"),
    });
  },
};

const start = async (): Promise<void> => {
  const { VideoEditor } = await import("../src/studio/components/VideoEditor");
  const { Toaster } = await import("../src/components/ui/toaster");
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
        <Toaster />
      </div>
    </StrictMode>
  );
};

start();
