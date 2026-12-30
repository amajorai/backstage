// The edits that take a while: each shows its progress in one message and
// puts its result on the canvas as a new layer.
import { toast } from "@yusufceng1z/ding-react";
import { useCallback, useEffect, useRef } from "react";
import { create } from "zustand";
import { addResultOverSource } from "@/components/editor/new-layer-placement";
import type { BgRemovalPipelineOptions } from "@/lib/bg-removal-pipeline";
import { editImageWithGemini } from "@/lib/color-background";
import { cropToVisible } from "@/lib/crop-to-visible";
import { getGeminiApiKey } from "@/lib/gemini-store";
import { loadImage } from "@/lib/load-image";
import { useRunningJob } from "@/lib/updates/running-jobs";
import { useEditorStoreApi } from "@/stores/editor-store-context";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import type { EditorStore, ImageLayer } from "@/stores/use-editor-store";

// The toolbar and the canvas menu each use this hook, so what runs is kept
// per project and not per hook: one edit at a time in a project.
const useRunningEdits = create<{ stores: ReadonlySet<EditorStore> }>(() => ({
  stores: new Set(),
}));

/** Marks the project busy. False when an edit already runs in it. */
export function beginEdit(store: EditorStore): boolean {
  const { stores } = useRunningEdits.getState();
  if (stores.has(store)) {
    return false;
  }
  useRunningEdits.setState({ stores: new Set([...stores, store]) });
  return true;
}

export function endEdit(store: EditorStore): void {
  const { stores } = useRunningEdits.getState();
  useRunningEdits.setState({
    stores: new Set([...stores].filter((other) => other !== store)),
  });
}

/** Runs an edit and returns what to say when it is done. */
type Edit = (say: (progress: string) => void) => Promise<string>;
export type RunEdit = (
  start: string,
  failure: string,
  edit: Edit
) => Promise<void>;

/** The selected layer when it is an image. */
export function selectedImage(store: EditorStore): ImageLayer | null {
  const { activeLayerIds, layers } = store.getState();
  const layer = layers.find((l) => l.id === activeLayerIds[0]);
  return layer?.type === "image" ? layer : null;
}

/** Upscales to 4 times the size; for 2 times the result is made smaller. */
async function upscaled(
  dataUrl: string,
  scale: 2 | 4,
  model: string,
  say: (progress: string) => void
): Promise<string> {
  const { downloadUpscaler, getUpscalerStatus, upscaleImage } = await import(
    "@/lib/upscale"
  );
  const { available } = await getUpscalerStatus();
  if (!available) {
    say("Downloading upscaler (first run only)…");
    await downloadUpscaler();
  }
  // x4plus models only run at 4×
  const result = await upscaleImage(dataUrl, 4, model);
  if (scale === 4) {
    return result;
  }
  const img = await loadImage(result);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.naturalWidth / 2);
  canvas.height = Math.round(img.naturalHeight / 2);
  canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}

export function useAiEdits() {
  const editorStore = useEditorStoreApi();
  const isProcessing = useRunningEdits((s) => s.stores.has(editorStore));
  useRunningJob(isProcessing, "An AI edit");

  // A closed editor leaves no loading message behind
  const toastIds = useRef(new Set<string>());
  useEffect(() => {
    const ids = toastIds.current;
    return () => {
      for (const id of ids) {
        toast.dismiss(id);
      }
    };
  }, []);

  const run: RunEdit = useCallback(
    async (start, failure, edit) => {
      if (!beginEdit(editorStore)) {
        toast.info("Another AI edit is still running in this project");
        return;
      }
      const id = toast.loading(start, { duration: 0 }) as string;
      toastIds.current.add(id);
      try {
        const done = await edit((progress) =>
          toast.loading(progress, { duration: 0, id })
        );
        toast.success(done, { id });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : failure, { id });
      } finally {
        toastIds.current.delete(id);
        endEdit(editorStore);
      }
    },
    [editorStore]
  );

  /** Puts the result over the image it was made from. */
  const addResult = async (dataUrl: string, source: ImageLayer) => {
    const { naturalHeight, naturalWidth } = await loadImage(dataUrl);
    addResultOverSource(editorStore, source, {
      dataUrl,
      height: naturalHeight,
      width: naturalWidth,
    });
  };

  /** Like `run`, for the selected image; does nothing without one. */
  const editSelected = async (
    start: string,
    failure: string,
    edit: (
      source: ImageLayer,
      say: (progress: string) => void
    ) => Promise<string>
  ) => {
    const source = selectedImage(editorStore);
    if (source) {
      await run(start, failure, (say) => edit(source, say));
    }
  };

  const removeBackground = (options?: BgRemovalPipelineOptions) =>
    editSelected(
      "Removing background...",
      "Failed to remove background",
      async (source, say) => {
        const { runBgRemovalPipeline } = await import(
          "@/lib/bg-removal-pipeline"
        );
        const { dataUrl, kind } = await runBgRemovalPipeline(
          source.dataUrl,
          say,
          options
        );
        await addResult(dataUrl, source);
        return kind === "gemini-only"
          ? "Background replaced with color"
          : "Background removed";
      }
    );

  return {
    addColorBackground: (color: string, extraPrompt: string) =>
      editSelected(
        "Adding color background...",
        "Failed to add background",
        async (source) => {
          const extra = extraPrompt.trim();
          const prompt = `Replace the background of this image with a solid flat ${color} color. Keep the subject (person, object, or foreground element) exactly as-is. Output the full image with the new solid color background.${extra ? ` Additional instructions: ${extra}` : ""}`;
          await addResult(
            await editImageWithGemini(source.dataUrl, prompt),
            source
          );
          return "Color background added";
        }
      ),
    editWithPrompt: (prompt: string) =>
      editSelected(
        "Applying AI edit...",
        "Failed to apply AI edit",
        async (source) => {
          await addResult(
            await editImageWithGemini(source.dataUrl, prompt),
            source
          );
          return "AI edit applied as new layer";
        }
      ),
    isProcessing,
    removeBackground,
    run,
    smartCrop: async () => {
      const source = selectedImage(editorStore);
      if (!source) {
        return;
      }
      const cropped = await cropToVisible(source);
      if (cropped === "empty") {
        toast.error("No visible pixels found");
      } else if (cropped === "no-border") {
        toast.info("No invisible border to remove");
      } else {
        const state = editorStore.getState();
        state.pushHistory("Smart Crop");
        state.updateLayer(source.id, cropped);
        toast.success("Invisible borders removed");
      }
    },
    upscale: (scale: 2 | 4, model: string) =>
      editSelected(
        `Upscaling ${scale}×… this may take a moment`,
        "Upscaling failed",
        async (source, say) => {
          await addResult(
            await upscaled(source.dataUrl, scale, model, say),
            source
          );
          return `Upscaled ${scale}×, new layer added`;
        }
      ),
  };
}

/** Whether to ask for a prompt and a color before the background goes. */
export async function asksBeforeBgRemoval(): Promise<boolean> {
  return (
    useAppSettingsStore.getState().bgRemovalGeminiEnabled &&
    Boolean(await getGeminiApiKey())
  );
}
